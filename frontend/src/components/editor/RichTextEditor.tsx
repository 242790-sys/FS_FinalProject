import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import { Placeholder } from '@tiptap/extension-placeholder';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  Bold,
  Code2,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  type LucideIcon,
  Minus,
  Quote,
  Redo2,
  Undo2,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Button } from '../ui/Button';
import './RichTextEditor.css';

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  label?: string;
  placeholder?: string;
  editable?: boolean;
  /** id of an element that describes the editor (hint/error). */
  describedBy?: string;
}

type UrlMode = 'link' | 'image' | null;

interface ToolDef {
  key: string;
  label: string;
  icon: LucideIcon;
  run: (e: Editor) => void;
  active?: (e: Editor) => boolean;
  can?: (e: Editor) => boolean;
}

const TOOLS: ToolDef[] = [
  {
    key: 'bold',
    label: 'Bold',
    icon: Bold,
    run: (e) => e.chain().focus().toggleBold().run(),
    active: (e) => e.isActive('bold'),
  },
  {
    key: 'italic',
    label: 'Italic',
    icon: Italic,
    run: (e) => e.chain().focus().toggleItalic().run(),
    active: (e) => e.isActive('italic'),
  },
  {
    key: 'h2',
    label: 'Heading',
    icon: Heading2,
    run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
    active: (e) => e.isActive('heading', { level: 2 }),
  },
  {
    key: 'h3',
    label: 'Subheading',
    icon: Heading3,
    run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(),
    active: (e) => e.isActive('heading', { level: 3 }),
  },
  {
    key: 'bullet',
    label: 'Bulleted list',
    icon: List,
    run: (e) => e.chain().focus().toggleBulletList().run(),
    active: (e) => e.isActive('bulletList'),
  },
  {
    key: 'ordered',
    label: 'Numbered list',
    icon: ListOrdered,
    run: (e) => e.chain().focus().toggleOrderedList().run(),
    active: (e) => e.isActive('orderedList'),
  },
  {
    key: 'quote',
    label: 'Quote',
    icon: Quote,
    run: (e) => e.chain().focus().toggleBlockquote().run(),
    active: (e) => e.isActive('blockquote'),
  },
  {
    key: 'code',
    label: 'Code block',
    icon: Code2,
    run: (e) => e.chain().focus().toggleCodeBlock().run(),
    active: (e) => e.isActive('codeBlock'),
  },
  {
    key: 'rule',
    label: 'Divider',
    icon: Minus,
    run: (e) => e.chain().focus().setHorizontalRule().run(),
  },
];

const HISTORY: ToolDef[] = [
  {
    key: 'undo',
    label: 'Undo',
    icon: Undo2,
    run: (e) => e.chain().focus().undo().run(),
    can: (e) => e.can().undo(),
  },
  {
    key: 'redo',
    label: 'Redo',
    icon: Redo2,
    run: (e) => e.chain().focus().redo().run(),
    can: (e) => e.can().redo(),
  },
];

function safeUrl(raw: string): string | null {
  const url = raw.trim();
  if (!url) return null;
  const withScheme =
    /^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('/') ? url : `https://${url}`;
  return /^(https?:|mailto:|\/)/i.test(withScheme) ? withScheme : null;
}

/**
 * TipTap editor (StarterKit + Link + Image + Placeholder) with an accessible toolbar:
 * one tab stop, arrow keys move between buttons, toggles report aria-pressed.
 */
export function RichTextEditor({
  value,
  onChange,
  label = 'Story',
  placeholder = 'Tell your story…',
  editable = true,
  describedBy,
}: RichTextEditorProps) {
  const labelId = useId();
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [2, 3] }, link: false }),
      Link.configure({
        openOnClick: false,
        autolink: true,
        defaultProtocol: 'https',
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: null },
      }),
      Image.configure({ allowBase64: false }),
      Placeholder.configure({ placeholder }),
    ],
    content: value,
    editable,
    editorProps: {
      attributes: {
        class: 'rte-content article-body',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': labelId,
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
      },
    },
    onUpdate: ({ editor: e }) => onChangeRef.current(e.isEmpty ? '' : e.getHTML()),
  });

  // Keep the document in step when the value changes from outside (load, restore).
  useEffect(() => {
    if (!editor) return;
    const current = editor.isEmpty ? '' : editor.getHTML();
    if (value !== current) editor.commands.setContent(value || '', { emitUpdate: false });
  }, [editor, value]);

  useEffect(() => {
    editor?.setEditable(editable);
  }, [editor, editable]);

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!e) return null;
      const result: Record<string, boolean> = {};
      for (const t of [...TOOLS, ...HISTORY]) {
        result[`${t.key}:active`] = t.active ? t.active(e) : false;
        result[`${t.key}:can`] = t.can ? t.can(e) : true;
      }
      result['link:active'] = e.isActive('link');
      return result;
    },
  });

  const [urlMode, setUrlMode] = useState<UrlMode>(null);
  const [url, setUrl] = useState('');
  const [urlError, setUrlError] = useState('');
  const [focusIndex, setFocusIndex] = useState(0);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (urlMode) urlInputRef.current?.focus();
  }, [urlMode]);

  function openUrl(mode: Exclude<UrlMode, null>) {
    if (!editor) return;
    setUrlError('');
    setUrl(
      mode === 'link' ? ((editor.getAttributes('link').href as string | undefined) ?? '') : '',
    );
    setUrlMode(mode);
  }

  function applyUrl(e: FormEvent) {
    e.preventDefault();
    if (!editor || !urlMode) return;
    if (urlMode === 'link' && !url.trim()) {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      setUrlMode(null);
      return;
    }
    const href = safeUrl(url);
    if (!href) {
      setUrlError('Enter a web address that starts with http:// or https://.');
      return;
    }
    if (urlMode === 'link') {
      editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    } else {
      editor.chain().focus().setImage({ src: href, alt: '' }).run();
    }
    setUrlMode(null);
  }

  function onToolbarKey(e: KeyboardEvent<HTMLDivElement>) {
    const buttons = Array.from(
      toolbarRef.current?.querySelectorAll<HTMLButtonElement>('button.rte-tool') ?? [],
    );
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    let next: number;
    if (e.key === 'ArrowRight') next = (index + 1) % buttons.length;
    else if (e.key === 'ArrowLeft') next = (index - 1 + buttons.length) % buttons.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = buttons.length - 1;
    else return;
    e.preventDefault();
    setFocusIndex(next);
    buttons[next].focus();
  }

  const all: (ToolDef | 'sep' | 'link' | 'image')[] = [
    ...TOOLS.slice(0, 2),
    'link',
    'sep',
    ...TOOLS.slice(2),
    'image',
    'sep',
    ...HISTORY,
  ];
  let buttonIndex = -1;

  return (
    <div className={`rte${editable ? '' : ' is-readonly'}`}>
      <p id={labelId} className="visually-hidden">
        {label}
      </p>
      {editable && (
        <div
          ref={toolbarRef}
          role="toolbar"
          aria-label="Formatting"
          className="rte-toolbar"
          onKeyDown={onToolbarKey}
        >
          {all.map((item, i) => {
            if (item === 'sep')
              return <span key={`sep-${i}`} className="rte-sep" aria-hidden="true" />;
            buttonIndex += 1;
            const tabIndex = buttonIndex === focusIndex ? 0 : -1;
            if (item === 'link' || item === 'image') {
              const isLink = item === 'link';
              const Icon = isLink ? Link2 : ImagePlus;
              return (
                <button
                  key={item}
                  type="button"
                  className="rte-tool"
                  tabIndex={tabIndex}
                  aria-label={isLink ? 'Link' : 'Image from web address'}
                  title={isLink ? 'Link' : 'Image from web address'}
                  aria-pressed={isLink ? !!state?.['link:active'] : undefined}
                  aria-expanded={urlMode === item}
                  disabled={!editor}
                  onClick={() => (urlMode === item ? setUrlMode(null) : openUrl(item))}
                >
                  <Icon size={18} aria-hidden="true" />
                </button>
              );
            }
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                className="rte-tool"
                tabIndex={tabIndex}
                aria-label={item.label}
                title={item.label}
                aria-pressed={item.active ? !!state?.[`${item.key}:active`] : undefined}
                disabled={!editor || state?.[`${item.key}:can`] === false}
                onClick={() => editor && item.run(editor)}
              >
                <Icon size={18} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}

      {editable && urlMode && (
        <form
          className="rte-url"
          onSubmit={applyUrl}
          aria-label={urlMode === 'link' ? 'Link' : 'Image'}
        >
          <label htmlFor={`${labelId}-url`} className="visually-hidden">
            {urlMode === 'link' ? 'Link address' : 'Image address'}
          </label>
          <input
            ref={urlInputRef}
            id={`${labelId}-url`}
            className="input"
            type="url"
            inputMode="url"
            placeholder={
              urlMode === 'link' ? 'https://example.com' : 'https://example.com/photo.jpg'
            }
            value={url}
            aria-invalid={urlError ? true : undefined}
            aria-describedby={urlError ? `${labelId}-url-error` : undefined}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setUrlMode(null);
                editor?.commands.focus();
              }
            }}
          />
          <Button type="submit" size="sm" variant="primary">
            {urlMode === 'link'
              ? url.trim() || !state?.['link:active']
                ? 'Apply'
                : 'Remove link'
              : 'Insert'}
          </Button>
          <Button size="sm" onClick={() => setUrlMode(null)}>
            Cancel
          </Button>
          {urlError && (
            <p className="field-error rte-url-error" id={`${labelId}-url-error`}>
              {urlError}
            </p>
          )}
        </form>
      )}

      <EditorContent editor={editor} />
    </div>
  );
}
