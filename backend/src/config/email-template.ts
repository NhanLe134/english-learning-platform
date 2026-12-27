export function escapeEmailHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character] ?? character)
}

export function renderEmailShell(options: {
  subtitle: string
  badge: string
  badgeTone?: 'brand' | 'success'
  content: string
  footerNote?: string
}): string {
  const badgeSuccess = options.badgeTone === 'success'
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:'Be Vietnam Pro',Arial,Helvetica,sans-serif;color:#17181c">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f4f6"><tr><td style="padding:28px 12px" align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;overflow:hidden">
<tr><td style="height:4px;background:#c8102e;font-size:0;line-height:4px">&nbsp;</td></tr>
<tr><td style="padding:26px 32px 20px;border-bottom:1px solid #e5e7eb"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td><div style="color:#c8102e;font-size:18px;font-weight:700">Your English Voice</div><div style="margin-top:4px;color:#6b7076;font-size:12px">${options.subtitle}</div></td><td align="right" valign="middle"><span style="display:inline-block;padding:7px 13px;border-radius:999px;background:${badgeSuccess ? '#ecfdf5' : '#fef1f2'};color:${badgeSuccess ? '#065f46' : '#c8102e'};font-size:11px;font-weight:700;letter-spacing:.2px">${options.badge}</span></td></tr></table></td></tr>
<tr><td style="padding:32px">${options.content}</td></tr>
${options.footerNote ? `<tr><td style="padding:24px 32px;background:#f9fafb;border-top:1px solid #e5e7eb;color:#6b7076;font-size:12px;line-height:1.55">Hỗ trợ học viên: <a href="mailto:trangnn.ulis@gmail.com" style="color:#c8102e;text-decoration:none">trangnn.ulis@gmail.com</a> &nbsp;|&nbsp; Hotline: <strong style="color:#3d4046">0397 714 129</strong><br>Website: <a href="https://yourenglishvoice.vn" style="color:#c8102e;text-decoration:none">https://yourenglishvoice.vn</a><br><br>© 2026 Your English Voice. Bảo lưu mọi quyền. ${options.footerNote}</td></tr>` : ''}
</table></td></tr></table></body></html>`
}

export function emailButton(label: string, href: string): string {
  return `<a href="${escapeEmailHtml(href)}" style="display:inline-block;padding:12px 24px;border-radius:10px;background:#c8102e;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none">${label} →</a>`
}
