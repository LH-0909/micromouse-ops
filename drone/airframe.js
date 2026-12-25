import * as T from '../world/vendor/three.module.min.js';

const PI = Math.PI, TAU = 2 * PI;
const white = 0xf6f3ee, silver = 0xbfbcb8, titanium = 0x878480;
const carbon = 0x34312d, graphite = 0x504d49, black = 0x1a1713;
const signalOrange = 0xff6a26, amber = 0xd4521c;

// Sweep rounded rectangular sections in local +Z. Each section describes
// [z, halfWidth, bottom, top]. Separate end vertices keep the caps planar.
function shell(sections, radius) {
  const vertices = [], indices = [], n = 20;
  sections.forEach(([z, x, bottom, top], row) => {
    const r = Math.min(radius, x * .98, (top - bottom) * .49);
    for (let i = 0; i < n; ++i) {
      const quadrant = Math.floor(i / 5);
      const a = (quadrant + (i % 5) / 4) * PI / 2;
      vertices.push((quadrant === 1 || quadrant === 2 ? -1 : 1) * (x - r) + r * Math.cos(a),
        (quadrant < 2 ? top - r : bottom + r) + r * Math.sin(a), z);
      if (row) {
        const j = (row - 1) * n, a = j + i, b = j + (i + 1) % n;
        indices.push(a, b, a + n, b, b + n, a + n);
      }
    }
  });
  for (const end of [0, sections.length - 1]) {
    const j = vertices.length / 3;
    vertices.push(...vertices.slice(end * n * 3, (end + 1) * n * 3));
    for (let k = 1; k < n - 1; ++k) {
      if (end) indices.push(j, j + k, j + k + 1);
      else indices.push(j, j + k + 1, j + k);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// Only the rotors move relative to the airframe. Bake all other details
// together by surface finish, preserving vertex normals and paint colours.
function assemble(parts, root) {
  const batches = new Map(), point = new T.Vector3(), normalMatrix = new T.Matrix3();
  parts.updateMatrixWorld();
  parts.traverse(part => {
    if (!part.isMesh) return;
    const { material, geometry, matrixWorld, userData: { paint } } = part;
    if (!batches.has(material)) batches.set(material, { positions: [], normals: [], colors: [], indices: [] });
    const { positions, normals, colors, indices } = batches.get(material);
    const { position, normal } = geometry.attributes;
    const offset = positions.length / 3;
    normalMatrix.getNormalMatrix(matrixWorld);
    for (let i = 0; i < position.count; ++i) {
      point.fromBufferAttribute(position, i).applyMatrix4(matrixWorld).toArray(positions, positions.length);
      point.fromBufferAttribute(normal, i).applyNormalMatrix(normalMatrix).toArray(normals, normals.length);
      paint.toArray(colors, colors.length);
    }
    for (const i of geometry.index.array) indices.push(offset + i);
  });
  for (const [material, data] of batches) {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.Float32BufferAttribute(data.positions, 3));
    geometry.setAttribute('normal', new T.Float32BufferAttribute(data.normals, 3));
    geometry.setAttribute('color', new T.Float32BufferAttribute(data.colors, 3));
    geometry.setIndex(data.indices);
    const mesh = new T.Mesh(geometry, material);
    mesh.name = material.name;
    mesh.castShadow = mesh.receiveShadow = !material.isMeshBasicMaterial;
    root.add(mesh);
  }
}

// Integrate a swept two-blade silhouette and its trailing edge into a single
// alpha texture. This keeps the tips legible at high RPM without temporal AA.
function rotorTexture() {
  const size = 256, pixels = new Uint8Array(size * size * 4);
  const orange = [243, 105, 43], bright = [246, 243, 238], dark = [40, 37, 33];
  for (let y = 0; y < size; ++y) for (let x = 0; x < size; ++x) {
    const u = (x + .5) / size * 2 - 1, v = (y + .5) / size * 2 - 1;
    const r = Math.hypot(u, v);
    if (r > 1 || r < .083) continue;
    const a = Math.atan2(v, u) - .28 * r * r;
    const width = (.053 + .025 * Math.sin(PI * r)) / r;
    const phase = (a + PI * 2 + width) % PI;
    const blade = phase < 2 * width ? 1 : Math.exp(-(phase - 2 * width) * 4.2);
    const tip = r > .935, rim = r > .98 || (r > .919 && r < .935);
    const stripe = r > .82 && r < .85;
    const highlight = Math.max(0, Math.cos(2 * a - .45)) ** 6;
    const edge = phase < .59 * width;
    const rgb = stripe ? orange : tip || rim || edge ? bright : dark;
    const alpha = .07 + .47 * blade + .05 * r + (rim ? .28 : 0) + (tip ? .12 * highlight : 0);
    const index = (y * size + x) * 4;
    pixels.set(rgb, index);
    pixels[index + 3] = Math.round(alpha * 255);
  }
  const texture = new T.DataTexture(pixels, size, size);
  texture.colorSpace = T.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Inspection quadrotor in metres, with local forward -Z, up +Y. */
export function makeDrone() {
  const root = new T.Group(), parts = new T.Group();
  root.name = 'inspection-quadrotor';
  const paint = new T.MeshStandardMaterial({ name: 'ceramic', vertexColors: true, roughness: .29, metalness: .19 });
  const rubber = new T.MeshStandardMaterial({ name: 'composite', vertexColors: true, roughness: .58, metalness: .09 });
  const alloy = new T.MeshStandardMaterial({ name: 'titanium', vertexColors: true, roughness: .26, metalness: .58 });
  const glass = new T.MeshPhysicalMaterial({ name: 'optics', vertexColors: true, roughness: .09, metalness: .28, clearcoat: 1 });
  const led = new T.MeshBasicMaterial({ name: 'navigation-lights', vertexColors: true, toneMapped: false });
  const props = root.userData.props = [];
  const disk = new T.CircleGeometry(.62, 64).rotateX(-PI / 2);
  const spinning = new T.MeshBasicMaterial({
    map: rotorTexture(), side: T.DoubleSide, transparent: true, depthWrite: false,
    toneMapped: false, forceSinglePass: true
  });
  const cube = new T.BoxGeometry(), cylinder = new T.CylinderGeometry(1, 1, 1, 24);
  const detail = new T.CylinderGeometry(1, 1, 1, 8);
  function add(parent, geometry, finish, color, x = 0, y = 0, z = 0) {
    const part = new T.Mesh(geometry, finish);
    part.userData.paint = new T.Color(color);
    part.position.set(x, y, z);
    parent.add(part);
    return part;
  }
  function box(parent, finish, color, x, y, z, w, h, d) {
    const m = add(parent, cube, finish, color, x, y, z);
    m.scale.set(w, h, d);
    return m;
  }
  function drum(parent, finish, color, x, y, z, radius, height) {
    const m = add(parent, radius < .015 ? detail : cylinder, finish, color, x, y, z);
    m.scale.set(radius, height, radius);
    return m;
  }
  function strut(a, b, radius, color, finish = rubber) {
    const start = new T.Vector3(...a), end = new T.Vector3(...b);
    const mid = start.clone().lerp(end, .5);
    const m = drum(parts, finish, color, mid.x, mid.y, mid.z, radius, start.distanceTo(end));
    m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), end.sub(start).normalize());
  }
  function optic(x, y, z, r) {
    const ring = (finish, color, scale, offset, depth) =>
      drum(parts, finish, color, x, y, z - r * offset, r * scale, r * depth).rotation.x = PI / 2;
    ring(rubber, black, 1, 0, .48);
    ring(alloy, silver, .94, .23, .13);
    ring(paint, graphite, .87, .31, .1);
    ring(rubber, black, .81, .36, .08);
    ring(glass, 0x745341, .65, .41, .06);
    ring(glass, 0x272420, .57, .44, .05);
    ring(glass, black, .32, .47, .04);
    drum(parts, led, 0xece9e5, x - .28 * r, y + .29 * r, z - .48 * r, r * .09, .003).rotation.x = PI / 2;
  }

  // Fuselage: dark structural core, aluminium lower fairing, split pearl shell.
  add(parts, shell([
    [-.562, .175, -.038, .043], [-.544, .215, -.067, .059], [-.449, .279, -.114, .101],
    [-.31, .304, -.137, .146], [.23, .295, -.141, .15], [.47, .235, -.102, .107],
    [.529, .21, -.087, .08]
  ], .06), rubber, carbon);
  add(parts, shell([
    [-.558, .186, .048, .072], [-.519, .257, .046, .116], [-.39, .303, .046, .158],
    [-.26, .324, .045, .179], [.18, .317, .041, .19], [.35, .302, .029, .176],
    [.502, .254, .014, .14], [.54, .222, .015, .106]
  ], .048), paint, white);
  add(parts, shell([
    [-.53, .201, -.087, -.05], [-.405, .28, -.155, -.055], [-.22, .299, -.185, -.061],
    [.186, .28, -.19, -.072], [.408, .25, -.152, -.072], [.5, .201, -.109, -.071]
  ], .04), paint, silver);
  // Wide stereo visor, side radiator fins and rear status bar.
  add(parts, shell([[-.571, .179, -.047, .047], [-.554, .229, -.056, .053], [-.5, .257, -.056, .059]], .033), glass, black);
  for (const s of [-1, 1]) {
    optic(s * .142, 0, -.574, .042);
    box(parts, led, signalOrange, s * .232, .026, -.549, .054, .012, .01).rotation.y = -s * .64;
    box(parts, rubber, black, s * .303, -.007, 0, .013, .088, .298);
    for (let j = -4; j <= 4; ++j)
      box(parts, alloy, titanium, s * .311, -.006, j * .03, .009, .076, .011).rotation.x = -.31;
    box(parts, led, signalOrange, s * .125, -.001, .53, .118, .016, .007);
    box(parts, led, signalOrange, s * .316, .051, -.015, .008, .012, .221);
  }
  box(parts, alloy, graphite, 0, -.01, .531, .097, .06, .015);
  for (const s of [-1, 1]) optic(s * .047, .002, -.57, .017);

  // Removable battery with ribs, charge gauge and a GNSS puck on the nose.
  add(parts, shell([
    [-.141, .17, .154, .188], [-.091, .193, .15, .23], [.338, .189, .142, .226],
    [.49, .177, .112, .196], [.551, .155, .086, .162]
  ], .024), rubber, graphite);
  for (const s of [-1, 1]) {
    box(parts, alloy, silver, s * .158, .228, .114, .021, .008, .344);
    box(parts, paint, amber, s * .207, .183, .204, .016, .009, .107);
  }
  for (let i = 0; i < 5; ++i)
    box(parts, rubber, black, 0, .228, -.05 + i * .035, .22, .009, .016);
  drum(parts, alloy, silver, 0, .229, .19, .044, .007);
  drum(parts, rubber, carbon, 0, .234, .19, .035, .005);
  for (let j = 0; j < 4; ++j) box(parts, led, signalOrange, (j - 1.5) * .033, .229, .275, .022, .005, .011);
  for (let j = 0; j < 3; ++j)
    box(parts, rubber, black, 0, .203 - j * .008, .45 + j * .019, .235, .009, .011).rotation.x = .4;
  drum(parts, rubber, black, 0, .166, -.309, .112, .036);
  drum(parts, paint, white, 0, .19, -.309, .109, .024);
  for (const s of [-1, 1]) box(parts, paint, carbon, s * .022, .203, -.309, .025, .004, .095).rotation.y = -.46;

  // Four folding arms with swivel joints, tapered ducts, composite tubes
  // and stepped motor housings. Array order follows the frame clockwise.
  for (const [s, f] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = s * .98, z = f * .702, y = f < 0 ? .042 : .138;
    const base = new T.Vector3(s * .286, .014, f * .258);
    const delta = new T.Vector3(x, y, z).sub(base), length = delta.length();
    const arm = new T.Group();
    arm.position.copy(base);
    arm.rotation.set(-Math.asin(delta.y / length), Math.atan2(delta.x, delta.z), 0, 'YXZ');
    parts.add(arm);
    drum(parts, alloy, graphite, base.x, .02, base.z, .104, .185);
    drum(parts, paint, white, base.x, .115, base.z, .102, .037);
    drum(parts, alloy, titanium, base.x, .136, base.z, .049, .012);
    drum(parts, rubber, black, base.x, .144, base.z, .026, .007);
    add(arm, shell([
      [0, .103, -.083, .095], [.097, .1, -.072, .089], [.239, .07, -.051, .064],
      [.279, .064, -.049, .055]
    ], .039), paint, white);
    add(arm, shell([[.28, .063, -.048, .055], [.31, .06, -.047, .052]], .032), alloy, titanium);
    add(arm, shell([[.26, .059, -.045, .048], [length, .049, -.038, .041]], .032), rubber, carbon);
    box(arm, alloy, graphite, 0, .044, .464, .037, .009, .315);
    add(arm, shell([[.579, .058, -.046, .048], [.615, .063, -.052, .053]], .033), paint, amber);
    add(arm, shell([[.616, .065, -.054, .055], [.75, .1, -.078, .078], [length, .109, -.08, .074]], .042), paint, white);
    // Staggered motor plates, cooling vents, contrasting navigation beacons.
    drum(parts, rubber, black, x, y - .079, z, .089, .071);
    drum(parts, led, f < 0 ? signalOrange : 0xff702f, x, y - .076, z, .1, .034);
    drum(parts, paint, white, x, y + .004, z, .111, .13);
    drum(parts, alloy, titanium, x, y + .077, z, .107, .024);
    drum(parts, rubber, black, x, y + .119, z, .09, .071);
    for (let j = 0; j < 12; ++j) {
      const a = j * TAU / 12;
      box(parts, alloy, graphite, x + .09 * Math.sin(a), y + .118, z + .09 * Math.cos(a),
        .023, .047, .005).rotation.y = a;
    }
    drum(parts, alloy, silver, x, y + .158, z, .086, .013);
    drum(parts, rubber, black, x, y + .174, z, .063, .022);
    drum(parts, alloy, titanium, x, y + .19, z, .049, .032);
    drum(parts, rubber, black, x, y + .209, z, .023, .008);
    const rotor = new T.Group();
    rotor.name = 'rotor-' + (props.length + 1);
    rotor.position.set(x, y + .189, z);
    rotor.rotation.y = props.length * 1.81;
    const blade = new T.Mesh(disk, spinning);
    if (s === f) blade.rotation.x = PI;
    rotor.add(blade);
    root.add(rotor);
    props.push(rotor);
  }

  // Splayed undercarriage with replaceable skid boots.
  for (const s of [-1, 1]) {
    const x = s * .389;
    strut([x, -.56, -.454], [x, -.56, .415], .024, carbon);
    strut([x, -.56, -.454], [x, -.519, -.526], .024, carbon);
    for (const f of [-1, 1]) {
      strut([s * .231, -.104, f * .218], [x, -.556, f * .304], .026, black);
      strut([s * .231, -.104, f * .218], [s * .278, -.239, f * .244], .041, titanium, alloy);
      strut([s * .356, -.464, f * .286], [x, -.556, f * .304], .031, graphite, alloy);
      strut([x, -.56, f * .244], [x, -.56, f * .383], .033, black);
    }
  }

  // Isolated yaw mount, two-axis cradle and front multi-element camera.
  drum(parts, rubber, black, 0, -.181, -.354, .136, .093);
  drum(parts, alloy, titanium, 0, -.237, -.354, .102, .034);
  drum(parts, rubber, carbon, 0, -.261, -.354, .118, .028);
  add(parts, shell([
    [-.555, .121, -.485, -.284], [-.53, .14, -.499, -.269],
    [-.343, .139, -.499, -.269], [-.292, .107, -.474, -.28]
  ], .044), alloy, graphite);
  for (const s of [-1, 1]) {
    strut([s * .069, -.245, -.354], [s * .16, -.277, -.354], .028, silver, alloy);
    strut([s * .16, -.277, -.354], [s * .16, -.385, -.409], .028, silver, alloy);
    drum(parts, rubber, black, s * .157, -.382, -.409, .061, .068).rotation.z = PI / 2;
    drum(parts, alloy, silver, s * .192, -.382, -.409, .045, .008).rotation.z = PI / 2;
  }
  optic(-.029, -.386, -.565, .094);
  optic(.084, -.338, -.562, .03);
  box(parts, led, signalOrange, .085, -.397, -.557, .03, .012, .005);
  assemble(parts, root);
  return root;
}
