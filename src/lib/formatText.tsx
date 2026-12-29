import type { ReactNode } from 'react'

/**
 * Safely renders WhatsApp-style inline formatting without dangerouslySetInnerHTML.
 * Supports *bold*, _italics_, ~strikethrough~, and `code`.
 */
const TOKEN = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|`[^`\n]+`)/g

export function renderFormattedText(text: string): ReactNode[] {
  const lines = text.split('\n')
  const nodes: ReactNode[] = []

  lines.forEach((line, lineIndex) => {
    const parts = line.split(TOKEN)
    parts.forEach((part, partIndex) => {
      const key = `${lineIndex}-${partIndex}`
      if (!part) return
      if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
        nodes.push(
          <strong key={key} className="font-semibold">
            {part.slice(1, -1)}
          </strong>,
        )
      } else if (part.startsWith('_') && part.endsWith('_') && part.length > 2) {
        nodes.push(
          <em key={key} className="italic">
            {part.slice(1, -1)}
          </em>,
        )
      } else if (part.startsWith('~') && part.endsWith('~') && part.length > 2) {
        nodes.push(
          <s key={key} className="opacity-75">
            {part.slice(1, -1)}
          </s>,
        )
      } else if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        nodes.push(
          <code key={key} className="rounded bg-black/20 px-1 py-0.5 font-mono text-[0.9em]">
            {part.slice(1, -1)}
          </code>,
        )
      } else {
        nodes.push(<span key={key}>{part}</span>)
      }
    })
    if (lineIndex < lines.length - 1) nodes.push(<br key={`br-${lineIndex}`} />)
  })

  return nodes
}
