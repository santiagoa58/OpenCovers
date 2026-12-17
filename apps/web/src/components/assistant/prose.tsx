import type { ComponentProps } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "cn";

type Props<Tag extends keyof React.JSX.IntrinsicElements> = ComponentProps<Tag> & { node?: unknown };

/** A table is wider than a phone more often than not: it scrolls inside its own frame and the answer stays put. */
function Table({ node: _node, className, ...props }: Props<"table">) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className={cn("w-full border-collapse text-left text-sm", className)} {...props} />
    </div>
  );
}

/** A link of an answer leaves the app, so it opens beside it and the conversation stays. */
function Link({ node: _node, className, ...props }: Props<"a">) {
  return <a className={cn("font-medium underline underline-offset-2", className)} target="_blank" rel="noreferrer noopener" {...props} />;
}

/** How each mark of an answer looks: the app's own type and spacing, nothing of a document page. */
const COMPONENTS: Components = {
  p: ({ node: _node, ...props }) => <p className="leading-relaxed" {...props} />,
  strong: ({ node: _node, ...props }) => <strong className="font-semibold" {...props} />,
  h1: ({ node: _node, ...props }) => <h3 className="font-heading text-base font-semibold" {...props} />,
  h2: ({ node: _node, ...props }) => <h3 className="font-heading text-base font-semibold" {...props} />,
  h3: ({ node: _node, ...props }) => <h4 className="text-sm font-semibold" {...props} />,
  h4: ({ node: _node, ...props }) => <h4 className="text-sm font-semibold" {...props} />,
  ul: ({ node: _node, ...props }) => <ul className="list-disc space-y-1 pl-5 marker:text-muted-foreground" {...props} />,
  ol: ({ node: _node, ...props }) => <ol className="list-decimal space-y-1 pl-5 marker:text-muted-foreground marker:tabular-nums" {...props} />,
  li: ({ node: _node, ...props }) => <li className="pl-0.5 leading-relaxed" {...props} />,
  hr: () => <hr className="border-border" />,
  blockquote: ({ node: _node, ...props }) => <blockquote className="border-l-2 border-border pl-3 text-muted-foreground" {...props} />,
  code: ({ node: _node, ...props }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]" {...props} />,
  pre: ({ node: _node, ...props }) => <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs [&_code]:bg-transparent [&_code]:p-0" {...props} />,
  table: Table,
  th: ({ node: _node, ...props }) => <th className="border-b bg-muted/60 px-3 py-2 text-xs font-medium whitespace-nowrap text-muted-foreground" {...props} />,
  td: ({ node: _node, ...props }) => <td className="border-b px-3 py-2 align-top tabular-nums [tr:last-child>&]:border-b-0" {...props} />,
  a: Link,
};

/** The assistant's words, with the marks it writes (lists, bold, tables) drawn as what they mean. */
export function Prose({ text }: { text: string }) {
  return (
    <div className="space-y-2.5 text-sm break-words">
      <Markdown remarkPlugins={[remarkGfm]} components={COMPONENTS}>
        {text}
      </Markdown>
    </div>
  );
}
