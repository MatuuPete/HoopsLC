// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { htmlToBlocks, selectionToHtml } from './htmlBlocks'
import { blocksToHtml } from './textBlocks'

describe('htmlToBlocks (Word documents)', () => {
  it('keeps headings, bold labels, lists, tables and links', () => {
    const html =
      '<h1>Game Plan</h1>' +
      '<p><strong>Focus:</strong> transition defense</p>' +
      '<ol><li>Sprint back<ol><li>Find your man</li></ol></li><li>Talk</li></ol>' +
      '<table><tr><td><p><strong>Player</strong></p></td><td><p><strong>Role</strong></p></td></tr>' +
      '<tr><td><p>Brunson</p></td><td><p>Lead <a href="https://x.io">guard</a></p></td></tr></table>'
    expect(blocksToHtml(htmlToBlocks(html))).toBe(
      '<h1>Game Plan</h1>' +
        '<p><strong>Focus:</strong> transition defense</p>' +
        '<ol><li>Sprint back<ol><li>Find your man</li></ol></li><li>Talk</li></ol>' +
        '<table><tbody><tr><th><strong>Player</strong></th><th><strong>Role</strong></th></tr>' +
        '<tr><td>Brunson</td><td>Lead <a href="https://x.io">guard</a></td></tr></tbody></table>',
    )
  })

  it('drops scripts, event handlers and unsafe links and images', () => {
    const html =
      '<p onclick="alert(1)">Hi <a href="javascript:alert(1)">there</a></p>' +
      '<script>alert(1)</script><img src="https://evil.example/x.png">'
    expect(blocksToHtml(htmlToBlocks(html))).toBe('<p>Hi there</p>')
  })

  it('keeps line breaks within a paragraph', () => {
    expect(blocksToHtml(htmlToBlocks('<p>One<br>Two</p>'))).toBe('<p>One<br>Two</p>')
  })
})

function setup(html: string) {
  document.body.innerHTML = `<div id="root">${html}</div>`
  return document.getElementById('root')!
}

function rangeOver(start: Node, startOffset: number, end: Node, endOffset: number): Range {
  const range = document.createRange()
  range.setStart(start, startOffset)
  range.setEnd(end, endOffset)
  return range
}

const text = (root: Element, selector: string) => root.querySelector(selector)!.firstChild!

describe('selectionToHtml', () => {
  it('strips classes and styles, keeping semantic formatting', () => {
    const root = setup('<p class="text-text" style="color:white">A <strong class="x">bold</strong> word</p>')
    const p = root.querySelector('p')!
    expect(selectionToHtml(rangeOver(p, 0, p, 3), root)).toBe('A <strong>bold</strong> word')
  })

  it('keeps bold when the selection sits inside a bold span', () => {
    const root = setup('<p>Plain <strong>very bold</strong></p>')
    const t = text(root, 'strong')
    expect(selectionToHtml(rangeOver(t, 0, t, 4), root)).toBe('<strong>very</strong>')
  })

  it('rebuilds a table around a partial row selection', () => {
    const root = setup(
      '<div class="wrap"><table class="t"><tbody><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></tbody></table></div>',
    )
    const range = rangeOver(text(root, 'tr:nth-child(2) td:first-child'), 0, text(root, 'tr:nth-child(2) td:last-child'), 1)
    expect(selectionToHtml(range, root)).toBe('<table><tbody><tr><td>c</td><td>d</td></tr></tbody></table>')
  })

  it('keeps the numbering of a partial ordered list', () => {
    const root = setup('<ol start="3"><li>three</li><li>four</li><li>five</li></ol>')
    const range = rangeOver(text(root, 'li:nth-child(2)'), 0, text(root, 'li:nth-child(3)'), 4)
    expect(selectionToHtml(range, root)).toBe('<ol start="4"><li>four</li><li>five</li></ol>')
  })

  it('copies whole blocks with a list in the middle', () => {
    const root = setup('<h2>Title</h2><ol><li>one</li><li>two</li></ol><p>after</p>')
    const range = rangeOver(text(root, 'h2'), 0, text(root, 'p'), 5)
    expect(selectionToHtml(range, root)).toBe('<h2>Title</h2><ol><li>one</li><li>two</li></ol><p>after</p>')
  })
})
