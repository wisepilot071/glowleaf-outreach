/**
 * Reduces an inbound email to the text the creator newly wrote: no quoted
 * history, no signature, no HTML artifacts.
 */

export function htmlToText(html: string): string {
  let h = html;
  h = h.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, "");
  // Quoted history in common clients.
  h = h.replace(/<blockquote[\s\S]*?<\/blockquote>/gi, "");
  h = h.replace(/<div[^>]*class="[^"]*gmail_quote[\s\S]*$/i, "");
  h = h.replace(/<div[^>]*id="?(?:divRplyFwdMsg|appendonsend)[\s\S]*$/i, "");
  h = h.replace(/<br\s*\/?>/gi, "\n");
  h = h.replace(/<\/(p|div|li|tr|h[1-6])>/gi, "\n");
  h = h.replace(/<[^>]+>/g, "");
  h = h
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#8377;|&#x20b9;/gi, "₹")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
  return h;
}

const CUT_PATTERNS: RegExp[] = [
  /^\s*On\s[^\n]{0,250}?(?:\n[^\n]{0,250}?)?\s*wrote:\s*$/im,
  /^\s*-{2,}\s*Original Message\s*-{2,}/im,
  /^\s*-{2,}\s*Forwarded message\s*-{2,}/im,
  /^\s*_{6,}\s*$/m,
  /^\s*From:\s[^\n]+\n(?:[^\n]*\n){0,3}?\s*(?:Sent|Date):\s/im,
  /^\s*Sent from my\s/im,
  /^\s*Get Outlook for\s/im,
  /^--\s?$/m,
];

const SIGN_OFF = /^(?:thanks|thank you|thanks a lot|many thanks|regards|best|best regards|warm regards|kind regards|warmly|cheers|thanks (?:&|and) regards|sincerely|love|xoxo|talk soon|best wishes)[\s,.!]*$/i;

export function extractAuthoredText(text: string | null | undefined, html: string | null | undefined): string {
  let t = (text && text.trim()) ? text : html ? htmlToText(html) : "";
  t = t.replace(/\r\n?/g, "\n").replace(/ /g, " ");

  let cut = t.length;
  for (const re of CUT_PATTERNS) {
    const m = re.exec(t);
    if (m && m.index < cut) cut = m.index;
  }
  t = t.slice(0, cut);

  let lines = t.split("\n").filter((l) => !/^\s*>/.test(l));

  // Drop a trailing sign-off block ("Thanks,\nRiya\n+91 98…").
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 8); i--) {
    if (SIGN_OFF.test(lines[i].trim())) {
      const before = lines.slice(0, i).join("\n").trim();
      if (before) lines = lines.slice(0, i);
      break;
    }
  }
  return lines
    .join("\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const AUTO_SUBJECT = /^(?:auto(?:matic)?[\s-]?reply|out of (?:the )?office|ooo\b|away from (?:the )?office|autoreply|auto:|on leave|vacation)/i;
const AUTO_BODY = /\b(?:i am|i'm|i will be) (?:currently )?(?:out of (?:the )?office|away|on leave|on vacation|travelling with limited)|this is an automated (?:reply|response|message)|automatic reply|auto-?reply|will respond (?:to your (?:email|message) )?(?:when|on my return|upon my return)|limited access to (?:my )?email/i;

export function looksAutomated(subject: string, body: string, headers: Record<string, string>): boolean {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).toLowerCase()]));
  if (h["auto-submitted"] && h["auto-submitted"] !== "no") return true;
  if ("x-autoreply" in h || "x-autorespond" in h || "x-auto-response-suppress" in h && /oof|autoreply/.test(h["x-auto-response-suppress"])) return true;
  if (/auto_reply|auto-reply|bulk|junk/.test(h["precedence"] ?? "")) return true;
  if (AUTO_SUBJECT.test(subject.replace(/^(?:re|fw|fwd):\s*/i, "").trim())) return true;
  return AUTO_BODY.test(body);
}
