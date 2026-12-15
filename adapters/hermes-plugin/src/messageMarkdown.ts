/**
 * The Markdown a rendered Hermes message reads as: headings, paragraphs, lists, quotes, code and
 * emphasis, read from the DOM's structure rather than its layout, so a message reads the same
 * while the host shows it and while Aperture hides it under an edited copy.
 */
const SKIP = new Set(["BUTTON", "SVG", "STYLE", "SCRIPT", "TEXTAREA"]);
const WRAP: Readonly<Record<string, string>> = { STRONG: "**", B: "**", EM: "*", I: "*", DEL: "~~", S: "~~" };
const HEADING = /^H([1-6])$/u;

function inline(node: Node, skip: (element: Element) => boolean): string {
  if (node.nodeType === 3) return (node.textContent ?? "").replace(/\s+/gu, " ");
  if (!(node instanceof Element) || SKIP.has(node.tagName.toUpperCase()) || skip(node)) return "";
  const inner = () => [...node.childNodes].map((child) => inline(child, skip)).join("");
  const tag = node.tagName.toUpperCase();
  if (tag === "BR") return "\n";
  if (tag === "CODE") return `\`${node.textContent ?? ""}\``;
  if (tag === "A") return `[${inner()}](${node.getAttribute("href") ?? ""})`;
  const wrap = WRAP[tag];
  return wrap ? `${wrap}${inner().trim()}${wrap}` : inner();
}

function blocks(element: Element, skip: (element: Element) => boolean, prefix = ""): string[] {
  const out: string[] = [];
  let run = "";
  const flush = () => {
    if (run.trim()) out.push(prefix + run.trim());
    run = "";
  };
  for (const child of element.childNodes) {
    if (!(child instanceof Element)) {
      run += inline(child, skip);
      continue;
    }
    const tag = child.tagName.toUpperCase();
    if (SKIP.has(tag) || skip(child)) continue;
    const level = HEADING.exec(tag)?.[1];
    if (level) {
      flush();
      out.push(`${prefix}${"#".repeat(Number(level))} ${inline(child, skip).trim()}`);
    } else if (tag === "P") {
      flush();
      out.push(prefix + inline(child, skip).trim());
    } else if (tag === "PRE") {
      flush();
      out.push(`${prefix}\`\`\`\n${(child.textContent ?? "").replace(/\n$/u, "")}\n\`\`\``);
    } else if (tag === "UL" || tag === "OL") {
      flush();
      const items = [...child.children].filter((item) => item.tagName.toUpperCase() === "LI");
      const lines = items.map((item, index) => {
        const marker = tag === "OL" ? `${index + 1}. ` : "- ";
        return prefix + marker + blocks(item, skip).join("\n").replace(/\n/gu, "\n  ");
      });
      out.push(lines.join("\n"));
    } else if (tag === "BLOCKQUOTE") {
      flush();
      out.push(blocks(child, skip, `${prefix}> `).join(`\n${prefix}>\n`));
    } else if (tag === "DIV" || tag === "SECTION" || tag === "ARTICLE" || tag === "LI") {
      flush();
      out.push(...blocks(child, skip, prefix));
    } else {
      run += inline(child, skip);
    }
  }
  flush();
  return out;
}

/** The message's Markdown, leaving out any element `skip` names (Aperture's own slot, say). */
export function messageMarkdown(element: Element, skip: (element: Element) => boolean = () => false): string {
  return blocks(element, skip).join("\n\n").trim();
}
