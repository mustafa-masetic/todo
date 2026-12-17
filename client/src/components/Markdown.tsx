import ReactMarkdown, { type Components } from "react-markdown";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import type { ReactNode } from "react";
import type { AttachmentSummary } from "../api";

const sanitizeSchema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), "input"],
  attributes: {
    ...defaultSchema.attributes,
    input: ["type", "checked", "disabled"]
  }
};

const keywords = new Set([
  "await",
  "async",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "default",
  "delete",
  "do",
  "else",
  "export",
  "extends",
  "finally",
  "for",
  "from",
  "function",
  "if",
  "import",
  "in",
  "instanceof",
  "let",
  "new",
  "of",
  "return",
  "static",
  "switch",
  "throw",
  "try",
  "type",
  "typeof",
  "var",
  "void",
  "while",
  "yield"
]);

interface HighlightedPart {
  text: string;
  role: "plain" | "keyword" | "function" | "string" | "comment";
}

const tokenPattern =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b[A-Za-z_$][\w$]*\b(?=\s*\()|\b(?:await|async|break|case|catch|class|const|continue|default|delete|do|else|export|extends|finally|for|from|function|if|import|in|instanceof|let|new|of|return|static|switch|throw|try|type|typeof|var|void|while|yield)\b)/g;

function highlight(source: string): HighlightedPart[] {
  const parts: HighlightedPart[] = [];
  let lastIndex = 0;
  for (const match of source.matchAll(tokenPattern)) {
    const index = match.index ?? 0;
    if (index > lastIndex) parts.push({ text: source.slice(lastIndex, index), role: "plain" });
    const text = match[0];
    let role: HighlightedPart["role"];
    if (text.startsWith("//") || text.startsWith("/*")) role = "comment";
    else if (text.startsWith('"') || text.startsWith("'") || text.startsWith("`")) role = "string";
    else if (keywords.has(text)) role = "keyword";
    else role = "function";
    parts.push({ text, role });
    lastIndex = index + text.length;
  }
  if (lastIndex < source.length) parts.push({ text: source.slice(lastIndex), role: "plain" });
  return parts;
}

function HighlightedCode({ source }: { source: string }) {
  return (
    <>
      {highlight(source).map((part, index) =>
        part.role === "plain" ? (
          <span key={index}>{part.text}</span>
        ) : (
          <span key={index} className={`code-${part.role}`}>
            {part.text}
          </span>
        )
      )}
    </>
  );
}

function textOf(children: ReactNode): string {
  if (typeof children === "string") return children;
  if (typeof children === "number") return String(children);
  if (Array.isArray(children)) return children.map(textOf).join("");
  return "";
}

export function Markdown({
  body,
  onChecklistToggle,
  compact = false,
  attachments = []
}: {
  body: string;
  onChecklistToggle?: (itemIndex: number) => void;
  compact?: boolean;
  attachments?: AttachmentSummary[];
}) {
  let checklistIndex = -1;
  const renderedBody = attachments.reduce(
    (source, attachment) => source.replaceAll(`attachment://${attachment.id}`, attachment.downloadUrl),
    body
  );
  const components: Components = {
    input({ node: _node, type, checked, ...props }) {
      if (type !== "checkbox") return <input {...props} type={type} />;
      checklistIndex += 1;
      const itemIndex = checklistIndex;
      return (
        <input
          className="markdown-checkbox"
          data-test-id={`markdown-checkbox-${itemIndex}`}
          type="checkbox"
          checked={Boolean(checked)}
          disabled={!onChecklistToggle}
          onChange={() => onChecklistToggle?.(itemIndex)}
        />
      );
    },
    pre({ node: _node, children, ...props }) {
      return (
        <pre {...props} className="code-block">
          {children}
        </pre>
      );
    },
    code({ node: _node, className, children, ...props }) {
      const source = textOf(children);
      const isBlock = Boolean(className?.startsWith("language-")) || source.includes("\n");
      return (
        <code {...props} className={className ? `${className} code-inline` : "code-inline"}>
          {isBlock ? <HighlightedCode source={source} /> : children}
        </code>
      );
    }
  };

  return (
    <div className={compact ? "md md-compact" : "md"}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeSanitize, sanitizeSchema]]} components={components}>
        {renderedBody}
      </ReactMarkdown>
    </div>
  );
}
