// A WhatsApp chat link for a stored mobile number (Lead Detail's WhatsApp
// button, owner's choice 2026-12-05). It only opens a chat: nothing is sent and
// nothing is logged, the same as Call client opening the dialler.
//
// wa.me wants the full international number, digits only. Numbers here are
// Indian mobiles typed by hand, so they arrive as "98765 43210", "098765…",
// "+91 98765…" or "91-98765…". Ten digits gets India's 91 in front; a leading
// 0 (trunk prefix) is dropped first. Anything that still isn't a plausible
// number gives null, and the button shows disabled rather than opening a chat
// with the wrong person.
export function whatsappNumber(mobile) {
  if (mobile == null) return null
  let digits = String(mobile).replace(/\D/g, '')
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  if (digits.length === 10) return `91${digits}`
  if (digits.length === 12 && digits.startsWith('91')) return digits
  return null
}

export function whatsappHref(mobile) {
  const n = whatsappNumber(mobile)
  return n ? `https://wa.me/${n}` : null
}
