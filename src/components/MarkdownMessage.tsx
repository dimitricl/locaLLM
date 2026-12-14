import { memo, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { Copy } from "lucide-react";
import { normalizeMarkdown } from "../lib/markdown";

const remarkPlugins = [remarkGfm];
const rehypePlugins = [rehypeHighlight];

function MarkdownMessageImpl({ content, live = false }: { content: string; live?: boolean }) {
  const tableReady = useMemo(() => (live ? "" : normalizeMarkdown(content)), [content, live]);
  if (live) return <span className="streaming-content">{content}</span>;
  return (
    <div className="markdown-body">
      <ReactMarkdown
        remarkPlugins={remarkPlugins}
        rehypePlugins={rehypePlugins}
        components={{
          pre({ children }) {
            return <>{children}</>;
          },
          code({ className, children, ...props }) {
            const text = String(children).replace(/\n$/, "");
            const block = Boolean(className) || text.includes("\n");
            return block ? (
              <div className="code-block">
                <button
                  type="button"
                  className="copy-code"
                  title="Copy code"
                  onClick={() => void navigator.clipboard.writeText(text)}
                >
                  <Copy size={12} /> Copy
                </button>
                <code className={className} {...props}>
                  {children}
                </code>
              </div>
            ) : (
              <code className={className} {...props}>
                {children}
              </code>
            );
          },
        }}
      >
        {tableReady}
      </ReactMarkdown>
    </div>
  );
}

export const MarkdownMessage = memo(MarkdownMessageImpl);
