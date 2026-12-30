import ExcelJS from 'exceljs';
import {
  resolveCompletedReason,
  resolveRejectionReason,
  type CompletedArchiveEntry,
  type WorkRecord,
} from '../shared/types.ts';

export async function buildWorkReportWorkbook(params: {
  works: WorkRecord[];
  processedEntries?: CompletedArchiveEntry[];
  rejectedWorks?: WorkRecord[];
  timeframe: string;
  scopeLabel: string;
}): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Dharmendra Working Portal';
  workbook.created = new Date();

  // Sheet 1: Combined Completed & Rejected Register
  const prSheet = workbook.addWorksheet('Completed & Rejected List');
  prSheet.columns = [
    { header: 'Outcome', key: 'outcome', width: 14 },
    { header: 'Record ID', key: 'recordId', width: 14 },
    { header: 'Work ID', key: 'workId', width: 14 },
    { header: 'Person Name', key: 'personName', width: 22 },
    { header: 'Person ID', key: 'personId', width: 14 },
    { header: 'Agent Name', key: 'agentName', width: 22 },
    { header: 'Agent ID', key: 'agentId', width: 14 },
    { header: 'Work Date', key: 'workDate', width: 14 },
    { header: 'EID Number', key: 'eidNumber', width: 22 },
    { header: 'SID Number', key: 'sidNumber', width: 22 },
    { header: 'Slip Date / Time', key: 'slipDateTime', width: 20 },
    { header: 'Reason / Note', key: 'note', width: 34 },
    { header: 'Work Details', key: 'workDetails', width: 36 },
  ];
  prSheet.getRow(1).font = { bold: true };

  for (const c of params.processedEntries || []) {
    const completedReason = resolveCompletedReason(c.verificationNote);
    const row = prSheet.addRow({
      outcome: 'Completed',
      recordId: c.id,
      workId: c.workId,
      personName: c.personName,
      personId: c.personId,
      agentName: c.assignedAgentName,
      agentId: c.assignedAgentId,
      workDate: c.workDate,
      eidNumber: c.eidNumber || '',
      sidNumber: c.sidNumber || '',
      slipDateTime: c.slipDate ? `${c.slipDate} ${c.slipTime || ''}`.trim() : '',
      note: completedReason,
      workDetails: c.workDetails,
    });
    row.getCell('outcome').font = { bold: true, color: { argb: 'FF15803D' } };
    row.getCell('note').font = { bold: true, color: { argb: 'FF15803D' } };
  }

  for (const r of params.rejectedWorks || []) {
    const resolved = resolveRejectionReason(
      r.rejectionReason || r.verificationNote || r.previousRejectedSummary || 'Rejected'
    );
    const row = prSheet.addRow({
      outcome: 'Rejected',
      recordId: r.id,
      workId: r.id,
      personName: r.personName,
      personId: r.personId,
      agentName: r.assignedAgentName,
      agentId: r.assignedAgentId,
      workDate: r.workDate,
      eidNumber: r.eidNumber || '',
      sidNumber: r.sidNumber || '',
      slipDateTime: r.slipDate ? `${r.slipDate} ${r.slipTime || ''}`.trim() : '',
      note: resolved.text || 'Rejected',
      workDetails: r.workDetails,
    });
    row.getCell('outcome').font = { bold: true, color: { argb: 'FFDC2626' } };
    row.getCell('note').font = { bold: true, color: { argb: 'FFDC2626' } };
  }

  // Sheet 2: Active Work Operations
  const sheet = workbook.addWorksheet('Active Work Operations');
  sheet.columns = [
    { header: 'Work ID', key: 'id', width: 14 },
    { header: 'Person Name', key: 'personName', width: 22 },
    { header: 'Person ID', key: 'personId', width: 14 },
    { header: 'Assigned Agent', key: 'assignedAgentName', width: 22 },
    { header: 'Agent ID', key: 'assignedAgentId', width: 14 },
    { header: 'Work Details', key: 'workDetails', width: 38 },
    { header: 'Assigned Date', key: 'assignedDate', width: 14 },
    { header: 'Work Date', key: 'workDate', width: 14 },
    { header: 'Expected Arrival', key: 'expectedArrivalTime', width: 16 },
    { header: 'Status', key: 'status', width: 20 },
    { header: 'EID Number', key: 'eidNumber', width: 22 },
    { header: 'SID Number', key: 'sidNumber', width: 22 },
    { header: 'Daily Confirmations', key: 'dailyConfirmations', width: 18 },
    { header: 'Unresolved', key: 'unresolved', width: 12 },
    { header: 'AI Photo Match', key: 'photoMatchResult', width: 16 },
  ];

  sheet.getRow(1).font = { bold: true };

  for (const w of params.works) {
    sheet.addRow({
      id: w.id,
      personName: w.personName,
      personId: w.personId,
      assignedAgentName: w.assignedAgentName,
      assignedAgentId: w.assignedAgentId,
      workDetails: w.workDetails,
      assignedDate: w.assignedDate,
      workDate: w.workDate,
      expectedArrivalTime: w.expectedArrivalTime,
      status: w.unresolved ? `${w.status} (UNRESOLVED)` : w.status,
      eidNumber: w.eidNumber || '',
      sidNumber: w.sidNumber || '',
      dailyConfirmations: `${w.dailyConfirmations}/7`,
      unresolved: w.unresolved ? 'YES' : 'NO',
      photoMatchResult: w.photoMatchResult || 'N/A',
    });
  }

  const summary = workbook.addWorksheet('Agent Workload Summary');
  summary.columns = [
    { header: 'Agent ID', key: 'agentId', width: 16 },
    { header: 'Agent Name', key: 'agentName', width: 26 },
    { header: 'Active Work Count', key: 'count', width: 18 },
    { header: 'Report Timeframe', key: 'timeframe', width: 24 },
    { header: 'Scope', key: 'scope', width: 24 },
  ];
  summary.getRow(1).font = { bold: true };

  const counts = new Map<string, { name: string; count: number }>();
  for (const w of params.works) {
    const cur = counts.get(w.assignedAgentId) || { name: w.assignedAgentName, count: 0 };
    cur.count += 1;
    counts.set(w.assignedAgentId, cur);
  }
  const sorted = Array.from(counts.entries()).sort((a, b) => b[1].count - a[1].count);
  for (const [agentId, info] of sorted) {
    summary.addRow({
      agentId,
      agentName: info.name,
      count: info.count,
      timeframe: params.timeframe,
      scope: params.scopeLabel,
    });
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
