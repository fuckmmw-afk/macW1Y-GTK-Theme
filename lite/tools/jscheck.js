// Syntax-check GNOME Shell ES modules with gjs (strips import/export lines).
const GLib = imports.gi.GLib;
let bad = 0;
for (const path of ARGV) {
    const [, bytes] = GLib.file_get_contents(path);
    const src = new TextDecoder().decode(bytes)
        .replace(/^\s*import\s[^;]*;?\s*$/gm, '')
        .replace(/^export\s+default\s+/gm, '')
        .replace(/^export\s+/gm, '');
    try {
        new Function(src);
        print(`SYNTAX_OK ${path}`);
    } catch (e) {
        bad++;
        print(`SYNTAX_ERR ${path}: ${e}`);
    }
}
imports.system.exit(bad ? 1 : 0);
