const extensions: Record<string,string> = {
    'javascript': 'js',
    'js': 'js',
    'typescript': 'ts',
    'ts': 'ts',
    'jsx': 'jsx',
    'tsx': 'tsx',
    'python': 'py',
    'py': 'py',
    'java' : 'java',
    'c': 'c',
    'c++': 'cpp',
    'cpp' : 'cpp',
    'html': 'html',
    'css': 'css',
    'json' : 'json',
    'sql' : 'sql',
    'bash': 'sh',
    'sh' : 'sh',
    'yaml' : 'yaml',
    'yml': 'yaml',
    'markdown' : 'md',
    'md' : 'md',
     'ruby': 'rb',
     'rb' : 'rb',
     'php': 'php',
};


export function codeFilename(language?: string): string {
    const normalizedLanguage = language?.toLocaleLowerCase().trim() ?? '';
    const extension = Object.prototype.hasOwnProperty.call(
       extensions,
      normalizedLanguage,
)
  ? extensions[normalizedLanguage]
  : 'txt';
    return `code.${extension}`;
    
}
