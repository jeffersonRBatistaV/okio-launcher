/* Sin dependencias del navegador: se prueba con node --test. */
export type DescBlock = { type: 'p'; text: string } | { type: 'ul'; items: string[] } | { type: 'h'; text: string }

/**
 * Parte una descripción en bloques: los párrafos se separan por líneas en blanco y las
 * líneas que empiezan por "*", "-", "–" o "•" forman una lista. Una línea entera entre corchetes
 * ("[Sobre el juego]", "【Características】"), como las usa la eShop, es un subtítulo.
 */
export function parseDescription(text: string): DescBlock[] {
  const out: DescBlock[] = []
  let para: string[] = []
  let list: string[] = []
  const endPara = () => {
    if (para.length) out.push({ type: 'p', text: para.join('\n') })
    para = []
  }
  const endList = () => {
    if (list.length) out.push({ type: 'ul', items: list })
    list = []
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const bullet = /^[*•\-–]\s+(.+)$/.exec(line)
    const heading = /^(?:\[([^\]]{1,60})\]|【([^】]{1,60})】)$/.exec(line)
    if (heading) {
      endPara()
      endList()
      out.push({ type: 'h', text: (heading[1] ?? heading[2]).trim() })
    } else if (!line) {
      endPara()
      endList()
    } else if (bullet) {
      endPara()
      list.push(bullet[1])
    } else {
      endList()
      para.push(line)
    }
  }
  endPara()
  endList()
  return out
}

/** Quita de la descripción la frase de entradilla cuando la repite al principio (pasa mucho en la eShop). */
export function withoutIntro(description: string, intro: string | undefined | null): string {
  const lead = intro?.trim()
  if (!lead) return description
  const text = description.trimStart()
  return text.startsWith(lead) ? text.slice(lead.length).replace(/^[\s.!:]*\n/, '').trimStart() : description
}
