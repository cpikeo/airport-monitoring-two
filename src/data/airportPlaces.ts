import { vicinityPoint } from './airportVicinity.ts'

// 参考《保山机场区域应急救援方格网图》，按跑道入口、联络道与机坪在卫星图上的位置近似配准。
// 图纸左南右北、上西下东。单位米，沿轴向北为正，横向东为正。只用于标注，不参与管控判定。
const pavementOffset = 13
export const runwayCodePoints = [800, 0, -800].map(x => vicinityPoint(x, pavementOffset))

type Kind = 'end' | 'terminal' | 'facility' | 'taxi' | 'stand' | 'rescue'
function place(name: string, x: number, y: number, zoom: number, kind: Kind = 'facility') {
  return { name, coordinates: vicinityPoint(x, y), zoom, kind }
}

// 机位按图中自北向南的编号排列，两个机坪的行距不同。
function stands(first: number, count: number, x: number, y: number, spacing: number) {
  return Array.from({ length: count }, (_, i) => place(String(first + i), x - i * spacing, y, 16.5, 'stand'))
}

export const airportPlaces = [
  place('跑道北端', 1200, pavementOffset, 12, 'end'),
  place('跑道南端', -1200, pavementOffset, 12, 'end'),
  place('新航站楼', -230, -462, 14, 'terminal'),
  place('老航站楼', 157, -351, 14, 'terminal'),
  place('新机坪', -226, -287, 14),
  place('老机坪', 138, -215, 14.4),
  place('通用机坪', 413, -219, 14),
  place('北围界出入口（北紧急出口）', 1445, 103, 14.2, 'rescue'),
  place('南围界出入口（南紧急出口）', -1375, 96, 14.2, 'rescue'),
  place('北端气象观测场', 855, 103, 14.4),
  place('中间气象观测场', -10, 96, 14.4),
  place('南端气象观测场', -873, 93, 14.4),
  place('油库', 112, -688, 14),
  place('公安分局', 366, -475, 14.5),
  place('污水站', -1245, -210, 14.5),
  place('航向天线', -1356, 13, 14.8),
  place('航向台机房', -1348, -51, 15.5),
  place('航向台变电室', -1234, -100, 16),
  place('防吹坪', -1235, 13, 16),
  place('PAPI灯', 936, 59, 15),
  place('下滑台', 918, 142, 15.2),
  place('下滑变电房', 513, 147, 15.2),
  place('全向信标', 635, 214, 15),
  place('围场路', -495, 158, 14.6),
  place('围场路', -718, -188, 15.6),
  place('机场出入口', -230, -681, 14.6),
  place('小型车区', -298, -614, 15.8),
  place('中型车区', -132, -597, 15.8),
  place('大型车区', -306, -557, 16.3),
  place('动力中心（变电站）', -15, -435, 15.5),
  place('消防水池', -42, -486, 16.5),
  place('水泵房', -3, -507, 17.2),
  place('特车库', -82, -386, 16.5),
  place('消防站', -77, -347, 15, 'rescue'),
  place('应急救援指挥中心', 59, -381, 16, 'rescue'),
  place('集合点', -96, -493, 16.8, 'rescue'),
  place('集合点', -96, -344, 17.5, 'rescue'),
  place('应急救援人员设备集结等待区', -72, -317, 18, 'rescue'),
  place('爆炸物处置点', 260, -455, 16.2, 'rescue'),
  place('隔离机位', 257, -225, 15.5, 'rescue'),
  place('A', -607, -146, 14.3, 'taxi'),
  place('B', -226, -188, 14.8, 'taxi'),
  place('C', -1175, -72, 14.3, 'taxi'),
  place('D', -980, -72, 14.3, 'taxi'),
  place('E', -307, -72, 14.3, 'taxi'),
  place('F', 219, -72, 14.3, 'taxi'),
  place('J', -1175, -171, 15.5, 'taxi'),
  place('K', -980, -171, 15.5, 'taxi'),
  place('Y', -1078, -191, 15.5, 'taxi'),
  place('M', -340, -248, 16, 'taxi'),
  place('N', -101, -248, 16, 'taxi'),
  place('T1', -227, -302, 16.5, 'taxi'),
  place('T2', 117, -268, 16.5, 'taxi'),
  ...stands(101, 5, -120, -353, 42),
  ...stands(201, 4, -160, -249, 43),
  ...stands(301, 8, 521, -193, 26),
  ...stands(309, 8, 521, -254, 26),
  ...['A', 'B', 'C', 'D'].map((letter, i) => place('直升机位' + letter, 600, -165 - i * 39, 17, 'stand')),
  ...Array.from({ length: 6 }, (_, i) => place('DX' + (i + 1), -114 - i * 40, -396, 17.5, 'rescue')),
]
