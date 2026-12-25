// Portal entry points, previews and experiment cards all use this list.
export const modules = [
['home','系统概览','SYSTEM OVERVIEW','system','汇集地图、实验指标与功能入口，快速回到你的导航任务。',['等轴测地图总览','实测排名与关键指标','全部实验快捷入口']],
['editor','环境建模','ENVIRONMENT LAB','core','将平面障碍转成三维建筑，调整高度、设置航点，直接模拟巡航。',['拖拽绘墙与擦除','3D 建模与巡航','TXT / JSON 导入导出']],
['planner','路径规划','PATH SEARCH','core','在平面或立体迷宫中比较九种搜索策略，逐步查看每次扩展。',['二维与三维路径搜索','启发权重与地形代价','单步检查与搜索回放']],
['race','实时竞速','RACE CENTER','core','同一张地图，四种搜索策略。比较路径、节点扩展与独立求解耗时。',['四算法同步对照赛','公共播放时间轴','耗时排名与节点曲线']],
['drone','无人机 3D 巡检','AERIAL INSPECTION','advanced','在滨海校区设定起终点，对比九种算法，跟踪飞行与采样进度。',['全域选点与航线规划','临时障碍与航线重规划','PX4 / ArduPilot 仿真遥测'],'drone/'],
['world','高德地图','ROAD NAVIGATION','advanced','在高德地图查地点、规划路线并查看路况。将选点带入三维场景模拟巡航。',['校园路网与算法对照','驾车、骑行、步行和公交地铁','模拟封路与轨迹回放'],'world/amap.html?v=amap-1216'],
['dynamic','动态导航','LIVE REPLANNING','advanced','环境发生变化，即刻重新决策。观察增量算法如何修复既有路径。',['D* Lite / LPA* / 重复 A*','手动与脚本插障','未知环境感知探索']],
['objective','多目标规划','MULTI-OBJECTIVE','advanced','不止最短，兼顾安全与效率。比较四个目标下的候选路径。',['长度 / 时间 / 风险 / 转向','四维权重设置','候选集 Pareto 筛选']],
['smooth','轨迹优化','TRAJECTORY','advanced','让栅格折线走向平顺轨迹，观察曲率与速度在优化后的变化。',['Bézier 与 LOS 优化','轨迹形态叠加比较','速度与曲率统计']],
['agents','多车协同','MULTI-AGENT','advanced','多台机器人共享空间，通过时空规划与冲突检测协同抵达目标。',['2—4 台机器人','CBS / 优先级时空 A*','冲突检测与同步回放']],
['bench','实验分析','PERFORMANCE','system','将搜索结果整理为可比较的证据，查看汇总并导出实验报告。',['九算法预录基准','CSV 导出与打印','实验保存与载入']],
['lab','算法实验室','TRACE INSPECTOR','system','停在一个搜索瞬间，追踪 Open、Closed 与 g、h、f 的变化。',['逐事件单步检查','搜索前沿状态表','启发函数过程解析']],
['history','历史回放','EXPERIMENT ARCHIVE','system','保留地图和实验参数，恢复过去的导航任务，再次求解与回放。',['浏览器本地实验记录','原图恢复与重新求解','记录选择与导出']],
['settings','系统设置','SYSTEM SETTINGS','system','配置默认算法、播放速度与保存偏好，让实验依照自己的节奏运行。',['默认算法与回放速度','网格和自动保存偏好','恢复默认配置']]
].map(([key,name,en,group,desc,features,url])=>({
  key, name, en, group, desc, features,
  standalone: url ?? `plus/arena-workbench.html#${key}`,
  preview: key==='drone' ? 'assets/screen-drone.png' : `assets/workspaces/${key}.jpg`
}));

export const workspace = new Map(modules.map(m=>[m.key, m]));
export const featured = ['drone', 'race', 'planner', 'world'].map(key=>workspace.get(key));
