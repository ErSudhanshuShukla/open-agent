import { useRef , useState} from 'react';
import { IconButton } from './IconButton.tsx';
import { codeFilename } from '../utils/codeFilename.ts';
import { Icon } from './Icon.tsx';
import type { ReactNode } from 'react';

type Props = {
    children : ReactNode,
};
    export function MarkdownCodeBlock({ children }: Props) {
        const [copied , setCopied] = useState(false);
        const codeRef = useRef<HTMLPreElement>(null);
        async function copy() {
            try {
                const code = codeRef.current?.textContent ?? '';
                await navigator.clipboard.writeText(code);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
            } catch (err) {
                console.error('Failed to copy code: ', err);
            }
        }


        function download() {
            const codeElement = codeRef.current?.querySelector('code');
            const code = codeElement?.textContent?? '';
            const languageClass = codeElement?.className ?? '';
            const language = languageClass.match(/language-([^\s]+)/)?.[1];
            const blob = new Blob([code], {
                type: 'text/plain;charset=utf-8',
            });

        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = codeFilename(language);
        document.body.appendChild(link);
        link.click();
        link.remove();
       window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        }


        return (
            <div className='my-5'>
                <div className = 'mb-2 flex flex-wrap justify-end gap-2'>
                    <IconButton
                    label = {copied ? 'Copied' : 'Copy code'}
                    onClick = {() => void copy()}
                    className = 'size-8'
                    >
                    <Icon name = {copied ? 'check' : 'copy'} />

                    </IconButton>  

                    <IconButton

                    label='Download code'
                    onClick={download}
                    className='size-8' >

                        <Icon name='download'/>
                    </IconButton>

                </div>

                <pre ref={codeRef}>
                    {children}
                </pre>
            </div>
        )
    }