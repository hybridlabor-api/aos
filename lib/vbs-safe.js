'use strict';

// VBScript string literals end at a double quote, so such a path is refused rather than escaped.
// The same paths also reach .bat wrappers, where % expands and & | ^ are cmd metacharacters.
function assertVbsSafe(...values) {
    for (const v of values) if (/["\r\n%&|^]/.test(String(v))) throw new Error(`path with a double quote, a cmd metacharacter (% & | ^) or a line break cannot go into a startup script: ${v}`);
}

module.exports = { assertVbsSafe };
