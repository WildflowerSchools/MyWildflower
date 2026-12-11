// Small Markdown renderer for staff-written guides (headings, lists, quotes, bold, italic, code, links).
// Input is escaped first, so only the markup produced here reaches the page.
import { Box } from "@mui/material";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');

export function markdownToHtml(text) {
  const out = [];
  let list = null;
  let para = [];
  const flushP = () => {
    if (para.length) out.push(`<p>${inline(para.join(" "))}</p>`);
    para = [];
  };
  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const raw of (text || "").replace(/\r/g, "").split("\n")) {
    const l = raw.trimEnd();
    const h = /^(#{1,4})\s+(.*)/.exec(l);
    const ol = /^\s*\d+[.)]\s+(.*)/.exec(l);
    const ul = /^\s*[-*•]\s+(.*)/.exec(l);
    const q = /^>\s?(.*)/.exec(l);
    if (!l.trim()) {
      flushP();
      closeList();
    } else if (h) {
      flushP();
      closeList();
      const lvl = Math.min(4, h[1].length + 2);
      out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`);
    } else if (ol || ul) {
      flushP();
      const kind = ol ? "ol" : "ul";
      if (list !== kind) {
        closeList();
        out.push(`<${kind}>`);
        list = kind;
      }
      out.push(`<li>${inline((ol || ul)[1])}</li>`);
    } else if (q) {
      flushP();
      closeList();
      out.push(`<blockquote>${inline(q[1])}</blockquote>`);
    } else para.push(l);
  }
  flushP();
  closeList();
  return out.join("\n");
}

export default function Markdown({ text }) {
  return (
    <Box
      sx={{
        lineHeight: 1.6,
        "& h3, & h4": { mt: 2, mb: 1 },
        "& blockquote": { borderLeft: 3, borderColor: "divider", m: 0, pl: 2, color: "text.secondary" },
        "& a": { color: "primary.main" },
      }}
      dangerouslySetInnerHTML={{ __html: markdownToHtml(text) }}
    />
  );
}

/** Five squares, filled up to the score. */
export function RubricBar({ score }) {
  return (
    <Box component="span" aria-label={`${score} of 5`} sx={{ display: "inline-flex", gap: "3px", verticalAlign: "middle" }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Box key={i} component="i" sx={{ width: 10, height: 10, borderRadius: "2px", bgcolor: i <= score ? "primary.main" : "action.disabledBackground" }} />
      ))}
    </Box>
  );
}

export const verdictColor = (v) => (!v ? "default" : v.startsWith("Ready") ? "success" : v.startsWith("Nearly") ? "warning" : "error");
