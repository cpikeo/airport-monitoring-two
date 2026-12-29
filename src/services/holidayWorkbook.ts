import {
  checkHolidayEntry, dateKey, holidayLabels, holidaySources, holidayTypes, yearOf,
  type HolidayEntry, type HolidayInput, type HolidaySource,
} from './holidayCalendar'

const fields = ['年度', '配置名称', '日期类型', '开始日期', '结束日期', '数据来源', '配置依据', '备注'] as const
const mediaType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export interface ImportRow {
  line: number
  entry: HolidayInput
  error: string
}

export async function readHolidayWorkbook(file: File, year: number) {
  if (!/\.xlsx$/i.test(file.name) || file.size > 5 * 1024 * 1024) throw new Error('请选择 5 MB 以内的 .xlsx 文件。')
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  const data = await file.arrayBuffer()
  await workbook.xlsx.load(data as unknown as Parameters<typeof workbook.xlsx.load>[0], { ignoreNodes: [
    'drawing', 'picture', 'conditionalFormatting', 'dataValidations', 'extLst', 'sheetProtection',
  ] })
  const sheet = workbook.worksheets[0]
  if (!sheet || sheet.rowCount > 2001) throw new Error('请使用节假日导入模板，每次最多导入 2,000 行。')
  const header = sheet.getRow(1)
  const columns = fields.map(field => {
    for (let index = 1; index <= header.cellCount; index++) if (header.getCell(index).text.trim() === field) return index
    return 0
  })
  if (columns.slice(0, 6).some(index => index === 0)) throw new Error('表头缺少必填列，请使用节假日导入模板。')
  const rows: ImportRow[] = []
  sheet.eachRow((row, line) => {
    if (line === 1) return
    const values = columns.map(index => index ? row.getCell(index).value : null)
    const text = values.map(value => value instanceof Date && Number.isFinite(+value) ? dateKey(+value)
      : typeof value === 'number' || typeof value === 'string' ? String(value).trim() : '')
    if (values.every(value => value === null || value === undefined || value === '')) return
    const [fileYear, name = '', type, start = '', end = '', source, reference = '', note = ''] = text
    const choice = holidayTypes.find(item => holidayLabels[item] === type)
    const entry = { name, type: choice ?? 'custom', start, end, source: source as HolidaySource, reference, note }
    const error = values.some(value => value && typeof value === 'object' && ('formula' in value || 'sharedFormula' in value)) ? '请填写值而非公式。'
      : Number(fileYear) !== year || (start && yearOf(start) !== year) || (end && yearOf(end) !== year)
        ? '年度及起止日期必须属于当前年度。'
        : !choice ? '日期类型无效。' : checkHolidayEntry(entry)
    rows.push({ line, entry, error })
  })
  if (!rows.length) throw new Error('工作簿没有可导入的记录。')
  return rows
}

export async function downloadHolidayWorkbook(year: number, rows?: readonly { entry: HolidayEntry; status: string }[]) {
  const { default: ExcelJS } = await import('exceljs')
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('节假日配置', { views: [{ state: 'frozen', ySplit: 1 }] })
  sheet.columns = [...fields, ...(rows ? ['配置状态', '更新人员', '更新时间（北京时间）'] : [])]
    .map((header, index) => ({ header, width: [12, 26, 24, 17, 17, 21, 30, 33, 14, 16, 26][index] ?? 20 }))
  const header = sheet.getRow(1)
  header.font = { color: { argb: 'FFFFFFFF' }, bold: true }
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF235CF4' } }
  sheet.autoFilter = { from: 'A1', to: rows ? 'K1' : 'H1' }
  if (rows) {
    const dateFormatter = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'medium' })
    for (const { entry, status } of rows) {
      sheet.addRow([year, entry.name, holidayLabels[entry.type], entry.start, entry.end, entry.source,
        entry.reference, entry.note, status, entry.updatedBy, entry.updatedAt ? dateFormatter.format(entry.updatedAt) : ''])
    }
  } else {
    sheet.getColumn(4).numFmt = 'yyyy-mm-dd'
    sheet.getColumn(5).numFmt = 'yyyy-mm-dd'
    for (let row = 2; row <= 367; row++) {
      sheet.getCell(row, 3).dataValidation = { type: 'list', allowBlank: true,
        formulae: ['"' + holidayTypes.map(type => holidayLabels[type]).join(',') + '"'] }
      sheet.getCell(row, 6).dataValidation = { type: 'list', allowBlank: true,
        formulae: ['"' + holidaySources.slice(0, 2).join(',') + '"'] }
    }
  }
  const bytes = await workbook.xlsx.writeBuffer()
  const url = URL.createObjectURL(new Blob([bytes], { type: mediaType }))
  const link = document.createElement('a')
  link.href = url
  link.download = year + (rows ? '年度节假日配置.xlsx' : '年度节假日导入模板.xlsx')
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
