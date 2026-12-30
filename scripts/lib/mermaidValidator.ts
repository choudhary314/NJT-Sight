export interface MermaidValidationResult {
  valid: boolean;
  errors: string[];
}

const VALID_HEADERS = [
  /^flowchart\s+(TB|TD|BT|RL|LR)\b/,
  /^graph\s+(TB|TD|BT|RL|LR)\b/,
  /^sequenceDiagram\b/,
  /^stateDiagram(-v2)?\b/,
  /^classDiagram\b/,
  /^erDiagram\b/,
];

/**
 * Validates generated Mermaid v11 diagrams before writing them to docs/index.html
 * or README.md so malformed syntax cannot break GitHub Pages rendering.
 */
export function validateMermaidDiagram(
  diagramId: string,
  source: string,
): MermaidValidationResult {
  const errors: string[] = [];
  const lines = source
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('%%'));

  if (lines.length === 0) {
    return { valid: false, errors: [`${diagramId}: diagram is empty`] };
  }

  const header = lines[0];
  if (!VALID_HEADERS.some((re) => re.test(header))) {
    errors.push(`${diagramId}: unsupported or missing Mermaid header "${header}"`);
  }

  const isSequence = header.startsWith('sequenceDiagram');
  let blockDepth = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    // Disallow raw HTML tags inside Mermaid labels
    if (/<\/?(script|style|iframe|div|span|img|br)\b/i.test(line)) {
      errors.push(`${diagramId} line ${i + 1}: raw HTML tag found in Mermaid source`);
    }

    // Check balanced quotes per line
    const quoteCount = (line.match(/"/g) ?? []).length;
    if (quoteCount % 2 !== 0) {
      errors.push(`${diagramId} line ${i + 1}: unbalanced double quotes`);
    }

    if (isSequence) {
      if (/^(alt|opt|loop|par|critical|rect)\b/.test(line)) {
        blockDepth += 1;
      } else if (line === 'end') {
        blockDepth -= 1;
        if (blockDepth < 0) {
          errors.push(`${diagramId} line ${i + 1}: unexpected "end" without opening block`);
        }
      }
    } else {
      if (/^subgraph\b/.test(line)) {
        blockDepth += 1;
      } else if (line === 'end') {
        blockDepth -= 1;
        if (blockDepth < 0) {
          errors.push(`${diagramId} line ${i + 1}: unexpected "end" without opening subgraph`);
        }
      }

      // Check unquoted special characters inside square-bracket node labels: id[Label (foo)]
      const unquotedBracketLabel = /\b[A-Za-z0-9_]+\[([^"\]]+)\]/g;
      for (const match of line.matchAll(unquotedBracketLabel)) {
        const inner = match[1];
        if (/[()]/.test(inner)) {
          errors.push(
            `${diagramId} line ${i + 1}: unquoted parentheses inside node label "[${inner}]" — wrap label in double quotes`,
          );
        }
      }
    }
  }

  if (blockDepth !== 0) {
    errors.push(
      `${diagramId}: unclosed ${isSequence ? 'sequence block' : 'subgraph'} (depth=${blockDepth})`,
    );
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Escapes HTML special characters for safe embedding inside <pre class="mermaid">.
 * Browser HTML parsing decodes &lt; &gt; &amp; back to raw Mermaid text before
 * Mermaid v11 reads element.textContent.
 */
export function escapeForHtmlPre(source: string): string {
  return source
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
