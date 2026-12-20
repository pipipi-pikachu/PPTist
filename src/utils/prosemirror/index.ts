import { EditorState } from 'prosemirror-state'
import { type DirectEditorProps, EditorView } from 'prosemirror-view'
import { Schema, DOMParser } from 'prosemirror-model'
import { buildPlugins, type PluginOptions } from './plugins/index'
import { schemaNodes, schemaMarks } from './schema/index'
import { textBoxParagraph } from './schema/nodes'
import { TextBoxContentParser, inlineFontsizeSelector, pasteParagraphFontsize } from './paragraphFontsize'

const defaultSchema = new Schema({ nodes: schemaNodes, marks: schemaMarks })
const textBoxSchema = new Schema({
  nodes: { ...schemaNodes, paragraph: textBoxParagraph },
  marks: {
    ...schemaMarks,
    fontsize: {
      ...schemaMarks.fontsize,
      // 段落字号由节点解析，不能在重新打开或粘贴时变成每个字符的覆盖字号。
      parseDOM: [{
        tag: inlineFontsizeSelector,
        priority: 60,
        consuming: false,
        getAttrs: dom => dom.style.fontSize ? { fontsize: dom.style.fontSize } : false,
      }],
    },
  },
})

const textBoxParser = new TextBoxContentParser(textBoxSchema, DOMParser.fromSchema(textBoxSchema).rules)
export const parseTextBoxContent = (element: HTMLElement) => textBoxParser.parse(element)

export const createDocument = (content: string, schema = defaultSchema) => {
  const htmlString = `<div>${content}</div>`
  const parser = new window.DOMParser()
  const element = parser.parseFromString(htmlString, 'text/html').body.firstElementChild
  const contentParser = schema === textBoxSchema ? textBoxParser : DOMParser.fromSchema(schema)
  return contentParser.parse(element as HTMLElement)
}

export const initProsemirrorEditor = (
  dom: Element,
  content: string,
  props: Omit<DirectEditorProps, 'state'>,
  pluginOptions?: PluginOptions,
) => {
  const schema = pluginOptions?.paragraphFontsize ? textBoxSchema : defaultSchema
  return new EditorView(dom, {
    state: EditorState.create({
      doc: createDocument(content, schema),
      plugins: buildPlugins(schema, pluginOptions),
    }),
    ...(schema === textBoxSchema && { clipboardParser: textBoxParser, handlePaste: pasteParagraphFontsize }),
    ...props,
  })
}