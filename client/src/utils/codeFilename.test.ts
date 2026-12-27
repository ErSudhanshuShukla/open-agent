import { describe, it , expect } from 'vitest';
import { codeFilename } from './codeFilename';
describe('codeFilename', () =>{
    it('return correct javascript extension',() =>{
        expect(codeFilename('javascript')).toBe('code.js');
    });

    it('return correct typescript extension', () => {
        expect(codeFilename('typescript')).toBe('code.ts');

    });

    it('return correct python extension', () => {
        expect(codeFilename('python')).toBe('code.py');

    });

    it('return correct java extension', () => {
        expect(codeFilename('java')).toBe('code.java');
    });

    it('return correct c++ extension', () => {
        expect(codeFilename('c++')).toBe('code.cpp');
    });

    it('return correct html extension', () => {
        expect(codeFilename('html')).toBe('code.html');
    });

    it('return correct css extension', () => {
        expect(codeFilename('css')).toBe('code.css');
    });
  

    it('return correct json extension', () => {
        expect(codeFilename('json')).toBe('code.json');
    });


     
    it('return correct sql extension', () => {
        expect(codeFilename('sql')).toBe('code.sql');
    });

    
    it('return correct bash extension', () => {
        expect(codeFilename('bash')).toBe('code.sh');
    });

    
    it('return correct sh extension', () => {
        expect(codeFilename('sh')).toBe('code.sh');
    });

    
    it('return correct yaml extension', () => {
        expect(codeFilename('yaml')).toBe('code.yaml');
    });

    
    it('return correct yml extension', () => {
        expect(codeFilename('yml')).toBe('code.yaml');
    });

    
    it('return correct markdown extension', () => {
        expect(codeFilename('markdown')).toBe('code.md');
    });

    
    it('return correct md extension', () => {
        expect(codeFilename('md')).toBe('code.md');
    });

    
    it('return correct ruby extension', () => {
        expect(codeFilename('ruby')).toBe('code.rb');
    });

    
    it('return correct rb extension', () => {
        expect(codeFilename('rb')).toBe('code.rb');
    });

    
    it('return correct php extension', () => {
        expect(codeFilename('php')).toBe('code.php');
    });



    
it('returns correct JSX extension', () => {
    expect(codeFilename('jsx')).toBe('code.jsx');
});

it('returns correct TSX extension', () => {
    expect(codeFilename('tsx')).toBe('code.tsx');
});

it('returns correct C extension', () => {
    expect(codeFilename('c')).toBe('code.c');
});

it('handles uppercase language names', () => {
    expect(codeFilename('JavaScript')).toBe('code.js');
});

it('handles unknown language', () => {
    expect(codeFilename('unknown')).toBe('code.txt');
});

it('handles missing language', () => {
    expect(codeFilename()).toBe('code.txt');
});

it('handles empty language', () => {
    expect(codeFilename('')).toBe('code.txt');
});

it('handles constructor as unknown language', () => {
    expect(codeFilename('constructor')).toBe('code.txt');
});

it('handles __proto__ as unknown language', () => {
    expect(codeFilename('__proto__')).toBe('code.txt');
});

it('handles proto as unknown language', () => {
    expect(codeFilename('proto')).toBe('code.txt');
});

});
