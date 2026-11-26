import React, { createContext, useContext, useState, ReactNode, isValidElement } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import rehypeHighlight from "rehype-highlight";
import { Check, Copy } from "lucide-react";
import "highlight.js/styles/github-dark.css";
import "katex/dist/katex.min.css";

const InsidePreContext = createContext(false);

function extractTextFromChildren(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractTextFromChildren).join("");
  if (isValidElement<{ children?: ReactNode }>(node) && node.props?.children !== undefined) {
    return extractTextFromChildren(node.props.children);
  }
  return "";
}

function isSafeHref(href?: string): boolean {
  if (!href) return false;
  const trimmed = href.trim();
  return /^https?:\/\//i.test(trimmed) || trimmed.startsWith("/");
}

/**
 * Normalizes fenced code blocks and LaTeX math delimiters outside of code blocks
 * so \[...\], \(...\), and spaced fence headers like ``` c render cleanly.
 */
function normalizeAssistantMarkdown(raw: string): string {
  const segments = raw.split(/(```[\s\S]*?```)/g);
  return segments
    .map((segment, index) => {
      // Odd indices are fenced code blocks: normalize any accidental space after ``` (e.g., "``` c" -> "```c")
      if (index % 2 === 1) {
        return segment.replace(/^```[ \t]+([a-zA-Z0-9_+#.-]+)/, "```$1");
      }
      // Prose segment: convert \[...\] and \(...\) LaTeX delimiters to $$...$$ and $...$
      return segment
        .replace(/\\\[([\s\S]*?)\\\]/g, (_m, inner) => `$$${inner}$$`)
        .replace(/\\\(([\s\S]*?)\\\)/g, (_m, inner) => `$${inner}$`);
    })
    .join("");
}

function CodeBlock({
  language,
  codeText,
  children,
}: {
  language: string;
  codeText: string;
  children: ReactNode;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  return (
    <div className="my-3 overflow-hidden rounded-xl border border-slate-800 bg-[#0d1117] shadow-xs">
      <div className="flex select-none items-center justify-between border-b border-slate-800 bg-slate-900/90 px-3.5 py-1.5 text-[11px] text-slate-300">
        <span className="font-mono font-semibold uppercase tracking-wide text-slate-400" aria-hidden="true">
          {language}
        </span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label="Copy code"
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
        >
          {copied ? (
            <>
              <Check className="h-3 w-3 text-emerald-400" />
              <span className="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <InsidePreContext.Provider value={true}>
        <pre className="overflow-x-auto p-3.5 text-xs leading-relaxed text-slate-100">
          {children}
        </pre>
      </InsidePreContext.Provider>
    </div>
  );
}

function MarkdownCode({
  className,
  children,
  ...props
}: React.HTMLAttributes<HTMLElement>) {
  const insidePre = useContext(InsidePreContext);
  const isBlock = insidePre || Boolean(className && /language-|hljs/.test(className));

  if (isBlock) {
    return (
      <code className={`${className || ""} bg-transparent p-0 font-mono text-xs text-slate-100`} {...props}>
        {children}
      </code>
    );
  }

  return (
    <code
      className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-indigo-700 sm:text-xs"
      {...props}
    >
      {children}
    </code>
  );
}

export function AssistantMarkdown({ content }: { content: string }) {
  const normalized = normalizeAssistantMarkdown(content);

  return (
    <div className="space-y-2.5 text-xs leading-relaxed text-slate-800 sm:text-sm [&_.katex-display]:my-2 [&_.katex-display]:overflow-x-auto [&_.katex-display]:py-1">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, rehypeHighlight]}
        components={{
          h1: ({ children }) => (
            <h1 className="mt-3 text-base font-bold text-slate-900 first:mt-0 sm:text-lg">
              {children}
            </h1>
          ),
          h2: ({ children }) => (
            <h2 className="mt-3 text-sm font-bold text-slate-900 first:mt-0 sm:text-base">
              {children}
            </h2>
          ),
          h3: ({ children }) => (
            <h3 className="mt-2.5 text-xs font-bold text-slate-900 first:mt-0 sm:text-sm">
              {children}
            </h3>
          ),
          p: ({ children }) => <p className="leading-relaxed">{children}</p>,
          ul: ({ children }) => (
            <ul className="list-disc space-y-1 pl-5 marker:text-indigo-500">{children}</ul>
          ),
          ol: ({ children }) => (
            <ol className="list-decimal space-y-1 pl-5 marker:font-semibold marker:text-indigo-600">
              {children}
            </ol>
          ),
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          blockquote: ({ children }) => (
            <blockquote className="rounded-r-lg border-l-2 border-indigo-400 bg-indigo-50/40 px-3 py-1.5 italic text-slate-700">
              {children}
            </blockquote>
          ),
          table: ({ children }) => (
            <div className="my-2 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">{children}</table>
            </div>
          ),
          thead: ({ children }) => <thead className="bg-slate-100 text-slate-700">{children}</thead>,
          th: ({ children }) => (
            <th className="border-b border-slate-200 px-3 py-2 font-semibold">{children}</th>
          ),
          td: ({ children }) => (
            <td className="border-b border-slate-100 px-3 py-2 align-top">{children}</td>
          ),
          a: ({ href, children }) => {
            if (!isSafeHref(href)) {
              return <span className="underline decoration-dotted">{children}</span>;
            }
            const isExternal = /^https?:\/\//i.test(href!);
            return (
              <a
                href={href}
                target={isExternal ? "_blank" : undefined}
                rel={isExternal ? "noopener noreferrer" : undefined}
                className="font-medium text-indigo-600 underline decoration-indigo-300 underline-offset-2 hover:text-indigo-700"
              >
                {children}
              </a>
            );
          },
          pre: ({ node, children }) => {
            const firstHastChild = (node as any)?.children?.[0];
            const hastClasses: unknown = firstHastChild?.properties?.className;
            let className = Array.isArray(hastClasses) ? hastClasses.join(" ") : "";

            if (!className) {
              const childArray = Array.isArray(children) ? children : [children];
              const codeEl = childArray.find((c): c is React.ReactElement<{ className?: string }> =>
                isValidElement(c)
              );
              className =
                codeEl && typeof codeEl.props?.className === "string"
                  ? codeEl.props.className
                  : "";
            }

            const langMatch = className.match(/language-([a-z0-9_+#-]+)/i);
            const language = langMatch ? langMatch[1] : "";
            const codeText = extractTextFromChildren(children).replace(/\n$/, "");
            return (
              <CodeBlock language={language} codeText={codeText}>
                {children}
              </CodeBlock>
            );
          },
          code: MarkdownCode,
        }}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
}
