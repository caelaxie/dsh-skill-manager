import ts from 'typescript'
import metadata from './package.json' with { type: 'json' }
import { defineConfig, type UserConfig } from 'vite'

export default defineConfig(({ mode }): UserConfig => {
  const client = mode === 'client'
  return {
    plugins: [{
      name: 'dsh-standard-decorators',
      enforce: 'pre',
      transform(source, id) {
        if (!id.endsWith('/src/index.ts')) return
        return ts.transpileModule(source, {
          compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
        }).outputText
      },
    }],
    build: {
      target: client ? 'es2022' : 'node22',
      emptyOutDir: !client,
      outDir: 'lib',
      minify: client,
      lib: {
        entry: client ? { client: 'src/browser.ts' } : { index: 'src/index.ts', typert: 'src/typert.ts' },
        formats: client ? ['cjs'] : ['es'],
        fileName: (_format, entry) => entry + '.js',
      },
      rolldownOptions: {
        external: client ? [/^react($|\/)/] : [/^node:/, /^@deepseek-ai\//],
        output: client ? {
          exports: 'named',
          banner: 'window.__ModuleLoader__.load({id:' + JSON.stringify(metadata.name) + ',factory:require=>{const module={exports:{}};const exports=module.exports;',
          footer: 'return module.exports},meta:()=>({})});',
        } : {},
      },
    },
  }
})
