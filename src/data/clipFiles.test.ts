import { describe, expect, it } from 'vitest'
import {
  MAX_FILE_BYTES,
  MAX_FILES_PER_CLIP,
  MAX_TEXT_PREVIEW_BYTES,
  acceptFiles,
  fileExtension,
  formatBytes,
  nameForPastedFile,
  previewKind,
  safeStorageName,
} from './clipFiles'

function fakeFile(name: string, size: number, type = 'application/pdf'): File {
  return { name, size, type } as File
}

describe('formatBytes', () => {
  it('scales units', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(20 * 1024 * 1024)).toBe('20 MB')
    expect(formatBytes(3.4 * 1024 ** 3)).toBe('3.4 GB')
  })
})

describe('fileExtension', () => {
  it('reads the last extension, upper-cased', () => {
    expect(fileExtension('report.final.pdf')).toBe('PDF')
    expect(fileExtension('notes.docx')).toBe('DOCX')
  })
  it('is empty for dotfiles and bare names', () => {
    expect(fileExtension('.env')).toBe('')
    expect(fileExtension('README')).toBe('')
    expect(fileExtension('trailing.')).toBe('')
  })
})

describe('safeStorageName', () => {
  it('strips characters storage keys reject', () => {
    expect(safeStorageName('Résumé (final) #2.pdf')).toBe('Resume-final-2.pdf')
    expect(safeStorageName('../../etc/passwd')).toBe('etc-passwd')
  })
  it('never returns an empty name', () => {
    expect(safeStorageName('???')).toBe('file')
  })
})

describe('nameForPastedFile', () => {
  it('keeps real names', () => {
    expect(nameForPastedFile(fakeFile('scan.pdf', 10))).toBe('scan.pdf')
  })
  it('dates generic pasted images', () => {
    const name = nameForPastedFile(fakeFile('image.png', 10, 'image/png'), new Date(2026, 10, 27, 9, 5, 3))
    expect(name).toBe('Screenshot 2026-11-27 09.05.03.png')
  })
})

describe('previewKind', () => {
  const kind = (name: string, type: string, size = 100) => previewKind({ name, type, size })

  it('recognises media and PDFs', () => {
    expect(kind('a.png', 'image/png')).toBe('image')
    expect(kind('a.pdf', 'application/pdf')).toBe('pdf')
    expect(kind('scan.pdf', 'application/octet-stream')).toBe('pdf')
    expect(kind('a.mp4', 'video/mp4')).toBe('video')
    expect(kind('a.m4a', 'audio/mp4')).toBe('audio')
  })

  it('shows text by type or extension, within a size cap', () => {
    expect(kind('notes.txt', 'text/plain')).toBe('text')
    expect(kind('data.json', 'application/json')).toBe('text')
    expect(kind('README.md', '')).toBe('text')
    expect(kind('huge.log', 'text/plain', MAX_TEXT_PREVIEW_BYTES + 1)).toBe('none')
  })

  it('reads Word documents', () => {
    expect(kind('a.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe('docx')
    expect(kind('a.docx', '')).toBe('docx')
  })

  it('has no preview for other office files and archives', () => {
    expect(kind('a.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')).toBe('none')
    expect(kind('a.doc', 'application/msword')).toBe('none')
    expect(kind('a.zip', 'application/zip')).toBe('none')
  })
})

describe('acceptFiles', () => {
  it('accepts files within limits', () => {
    const files = [fakeFile('a.pdf', 100), fakeFile('b.pdf', 200)]
    expect(acceptFiles(files, 0)).toEqual({ accepted: files, rejection: null })
  })

  it('turns away oversized and empty files with a reason', () => {
    const { accepted, rejection } = acceptFiles(
      [fakeFile('big.mov', MAX_FILE_BYTES + 1), fakeFile('blank.txt', 0), fakeFile('ok.pdf', 5)],
      0,
    )
    expect(accepted.map((f) => f.name)).toEqual(['ok.pdf'])
    expect(rejection).toBe('“big.mov” is over 50 MB; “blank.txt” is empty.')
  })

  it('caps the number of files per clip', () => {
    const files = [fakeFile('a.pdf', 1), fakeFile('b.pdf', 1), fakeFile('c.pdf', 1)]
    const { accepted, rejection } = acceptFiles(files, MAX_FILES_PER_CLIP - 2)
    expect(accepted.map((f) => f.name)).toEqual(['a.pdf', 'b.pdf'])
    expect(rejection).toBe(`A clip holds at most ${MAX_FILES_PER_CLIP} files.`)
  })
})
