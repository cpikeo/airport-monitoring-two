export interface Employee {
  id: string
  name: string
  phone: string
  department: string
  position: string
  status: '在职' | '离职'
  note: string
  createdAt?: number
  createdBy?: string
  updatedAt?: number
  updatedBy?: string
  leftAt?: number
  deletedAt?: number
}

export const initialEmployees: Employee[] = [
  { id: 'EMP-001', name: '周宁', phone: '138****0001', department: '机场运行保障部', position: '场务巡检员', status: '在职', note: '' },
  { id: 'EMP-027', name: '李航', phone: '138****0027', department: '机场安保部', position: '安检巡查员', status: '在职', note: '' },
  { id: 'EMP-036', name: '赵雨', phone: '138****0036', department: '机场运行保障部', position: '灯光维护员', status: '在职', note: '' },
  { id: 'EMP-041', name: '孙洋', phone: '138****0041', department: '消防救援部', position: '消防救援员', status: '在职', note: '' },
  { id: 'EMP-056', name: '陈静', phone: '138****0056', department: '机场安保部', position: '值班员', status: '在职', note: '' },
]
