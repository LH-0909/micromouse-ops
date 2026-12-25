"""Build the warm glass edition beside its source directory."""
from pathlib import Path
import re
from tempfile import NamedTemporaryFile
from zipfile import ZipFile, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parent
OUTPUT = ROOT.parent / 'Micromouse-Delta-Studio.zip'
FOLDERS = ('micromouse', 'assets', 'examples', 'tests', 'docs', 'results',
           'verification', 'world', 'plus', 'vendor', 'drone', 'sim', 'studio', 'devices', 'hardware')
FILES = (
    'index.html', 'glass.css', 'platform.css', 'platform.js', 'arena-workbench.html',
    'launch.py', 'solve_maze.py', 'run_experiments.py', 'package_submission.py',
    'requirements.txt', 'README.md', '启动平台.cmd', '启动仿真桥.cmd', 'open-platform.ps1',
    'package.json', 'package-lock.json', 'start-python.mjs', 'server.mjs',
)
REQUIRED = {
    'devices/index.html', 'devices/console.css', 'devices/console.js', 'devices/plot.js',
    'micromouse/devices.py', 'micromouse/robot_io.py', 'micromouse/flight_plan.py',
    'micromouse/flight_plan.mjs', 'docs/PLAN_API.md', 'docs/DEVICES.md', 'sim/flight_link.py',
    'docs/FLIGHT_LINK.md', 'tests/test_devices.py', 'tests/test_flight_link.py',
    'tests/test_flight_plan.py', 'hardware/README.md', 'hardware/ESP32Bench/ESP32Bench.ino',
    'hardware/ESP32Bench/Bench.h', 'hardware/tests/bench.cpp', 'verify-devices.mjs',
    *FILES, 'plus/volume/index.html','plus/volume/style.css','plus/volume/lab.js',
    'plus/workbench-glass.css', 'verify-glass.mjs', 'assets/python-bridge.js',
    *(f'assets/workspaces/{key}.jpg' for key in (
        'home', 'editor', 'planner', 'race', 'world', 'dynamic', 'objective',
        'smooth', 'agents', 'bench', 'lab', 'history', 'settings')),
    'tests/volume.mjs','verify-volume.mjs',
    'plus/volume/view.js','plus/volume/search.js','plus/volume/maps.js','world/map-lab.js', 'plus/bridge.js', 'plus/bridge.css', 'plus/portal.css', 'micromouse/core.py', 'micromouse/service.py', 'results/summary.csv',
    'examples/example_6x7.txt', 'tests/test_core.py', 'plus/portal.js',
    'plus/arena-workbench.html', 'plus/world/index.html', 'world/index.html',
    'docs/STUDIO.md', 'docs/AMAP.md', 'examples/campus-footprints.geojson', 'verify-studio.mjs',
    *(f'studio/{name}.js' for name in (
        'architecture', 'atlas', 'footprints', 'layout', 'model', 'overlay', 'view', 'workspace')),
    'studio/studio.css', 'world/geo-tools.js', 'world/geo-tools.css', 'world/transit.js',
    'world/traffic-detail.js', 'world/traffic-detail.css', 'verify-inspection-package.mjs',
    *(f'tests/{name}.mjs' for name in (
        'amap-ui', 'amap-traffic', 'studio-model', 'footprints', 'geo-tools', 'traffic-detail', 'transit')),
    'world/amap.html', 'world/amap.js', 'world/planner.js',
    'world/header.js','world/header.css','world/amap.css','world/journey.js',
    'world/geo/dalian.json','world/helsinki/roads.json','world/geo/interlaken-roads.json','world/road-lab.html', 'world/road-lab.js', 'world/road-lab.css',
    'world/data/dlou-campus.json', 'micromouse/roads.py', 'tests/test_roads.py',
    'drone/index.html', 'drone/drone.css', 'drone/app.js', 'drone/scene.js', 'drone/planner.js',
    'world/vendor/three.core.min.js', 'world/vendor/three.module.min.js', 'world/vendor/LICENSE',
    'plus/showcase.js', 'plus/workbench.js', 'plus/workspaces.js', 'assets/screen-drone.png',
    'drone/cruise-panel.js', 'tests/drone-cruise.mjs', 'verify-cruise.mjs',
    'drone/editor.js', 'drone/editor.css', 'drone/districts.js', 'drone/profile.js',
    'tests/inspection-browser.mjs', 'tests/sitl-feed.py', 'verify-inspection.mjs',
    'verify-route-editor.mjs', 'verify-sitl.mjs', 'verify-drone.mjs', 'verify-drone-complete.mjs', 'verify-drone-bridge.mjs',
    'drone/airframe.js', 'drone/atmosphere.js', 'drone/campus.js', 'drone/site.js',
    'drone/mission.js', 'drone/minimap.js', 'drone/telemetry.js', 'drone/icons.js', 'drone/planner-worker.js',
    'sim/drone_bridge.py', 'sim/requirements.txt', 'docs/DRONE-SITL.md', 'docs/DRONE.md',
    'tests/test_drone_bridge.py', 'tests/drone-planner.mjs', 'tests/drone-mission.mjs',
}
EXTENSIONS = {
    '.ino', '.h', '.cpp',
    '.geojson', '.bin', '.cmd', '.css', '.csv', '.glb', '.gltf', '.html', '.jpg', '.jpeg', '.js', '.json',
    '.md', '.mjs', '.png', '.ps1', '.py', '.svg', '.ttf', '.txt', '.webp', '.woff', '.woff2',
}
PRIVATE = re.compile(r'(^|[-_.])(credentials?|secrets?|tokens?|private|passwords?|keys?|local)([-_.]|$)', re.I)


def project_files():
    for name in FILES:
        yield ROOT / name
    yield from sorted(ROOT.glob('verify*.mjs'))
    for folder in FOLDERS:
        yield from sorted((ROOT / folder).rglob('*'))


def included(path):
    rel = path.relative_to(ROOT).as_posix()
    # Keep legacy entry redirects and test road fixtures, omit the old 3D applications.
    if rel.startswith('world/') and rel not in REQUIRED:
        return False
    if rel.startswith('plus/world/') and rel != 'plus/world/index.html':
        return False
    if rel == 'plus/screen-world.png' or (rel.startswith('assets/screen-') and rel != 'assets/screen-drone.png'):
        return False
    if rel.startswith('verification/') and path.stem.endswith('-error'):
        return False
    if rel.startswith('verification/') and not rel.startswith((
        'verification/studio-', 'verification/glass-', 'verification/cruise-', 'verification/uav-', 'verification/direct-', 'verification/drone-',
    )):
        return False
    for part in path.relative_to(ROOT).parts:
        if part.startswith('.') or part in {'node_modules', '__pycache__'} or PRIVATE.search(part):
            return False
    if path.suffix.lower() not in EXTENSIONS and path.name != 'LICENSE':
        return False
    return path.is_file() and not path.is_symlink() and path.resolve().is_relative_to(ROOT)


def build():
    # Verify the new copy before replacing any previous spatial release.
    with NamedTemporaryFile(dir=OUTPUT.parent, suffix='.zip.tmp', delete=False) as temp:
        draft = Path(temp.name)
    try:
        with ZipFile(draft, 'w', ZIP_DEFLATED) as archive:
            for path in project_files():
                if included(path):
                    archive.write(path, path.relative_to(ROOT))
        with ZipFile(draft) as archive:
            missing = REQUIRED.difference(archive.namelist())
            if missing:
                raise FileNotFoundError(f'Missing required files: {sorted(missing)}')
            corrupt = archive.testzip()
            if corrupt:
                raise ValueError(f'Corrupt ZIP member: {corrupt}')
        draft.replace(OUTPUT)
        print(f'Created and verified: {OUTPUT} ({OUTPUT.stat().st_size:,} bytes)')
    finally:
        draft.unlink(missing_ok=True)


if __name__ == '__main__':
    build()
