# DTCG Token Export

Turn existing CSS custom properties or Tailwind theme values into a W3C Design Tokens Community Group (DTCG) `tokens.json`. Source values are never invented: every token is read from the project's own file, and the export is a mapping, not a redesign.

## Source to token mapping

| Source | DTCG group | `$type` |
|---|---|---|
| `--color-*` or `theme.colors` | `color` | `color` |
| `--space-*` or `theme.spacing` | `space` | `dimension` |
| `--radius-*` or `theme.borderRadius` | `radius` | `dimension` |
| `--font-*` or `theme.fontFamily` | `font` | `fontFamily` |
| `--text-*` or `theme.fontSize` | `font-size` | `dimension` |
| `--shadow-*` or `theme.boxShadow` | `shadow` | `shadow` |
| `--duration-*`, `--ease-*` | `motion` | `duration` / `cubicBezier` |

## Steps

1. **Collect:** `rg -n "^\s*--[a-z0-9-]+:" <tokens.css>` or read the Tailwind theme block. Record name and raw value.
2. **Group:** split the name on the first hyphen after the category (`--color-brand-500` gives `color` > `brand` > `500`).
3. **Type:** assign `$type` from the table above. Set `$type` on the group when all children share it, so children inherit it.
4. **Alias:** when a value is `var(--color-brand-500)` or `theme.colors.brand[500]`, write `"{color.brand.500}"` as `$value`. Never copy the resolved value into the alias.
5. **Keep units:** `$value` stays in the source unit (`rem`, `px`, `oklch(...)`). Do not convert.
6. **Write** `tokens.json` next to the source file, then run the validation step.

## Example

```json
{
  "color": {
    "$type": "color",
    "brand": {
      "500": { "$value": "oklch(0.55 0.12 240)" },
      "700": { "$value": "oklch(0.40 0.10 240)" }
    },
    "text": {
      "default": { "$value": "{color.brand.700}" }
    }
  },
  "space": {
    "$type": "dimension",
    "4": { "$value": "4px" },
    "8": { "$value": "8px" },
    "16": { "$value": "16px" }
  },
  "radius": {
    "$type": "dimension",
    "md": { "$value": "12px" }
  },
  "font": {
    "body": { "$type": "fontFamily", "$value": ["Geist", "system-ui", "sans-serif"] }
  }
}
```

## Validation

Run after every export. Expected output is `OK`.

```bash
node -e 'const fs=require("fs");const root=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const get=p=>p.split(".").reduce((a,k)=>a&&a[k],root);const errs=[];const walk=(node,path,type)=>{for(const[k,v]of Object.entries(node)){if(k.startsWith("$")||typeof v!=="object"||v===null)continue;const p=path.concat(k);const t=v.$type??type;if("$value"in v){if(!t)errs.push("no $type: "+p.join("."));const m=typeof v.$value==="string"&&v.$value.match(/^\{(.+)\}$/);if(m&&!get(m[1]))errs.push("unresolved alias: "+p.join(".")+" -> "+m[1]);}else{if(!Object.keys(v).some(x=>!x.startsWith("$")&&typeof v[x]==="object"))errs.push("no $value: "+p.join("."));walk(v,p,t);}}};walk(root,[],undefined);console.log(errs.length?errs.join("\n"):"OK");' tokens.json
```

Checks performed:

1. **Valid JSON:** the parse step fails loudly on a syntax error.
2. **Every token has `$value`:** an object with neither `$value` nor nested groups is reported as `no $value`.
3. **Every token has `$type`:** own or inherited from an ancestor group. Missing type is reported as `no $type`.
4. **Aliases resolve:** every `{path.to.token}` must point at an existing path. Unresolved aliases are reported.

Any reported line is a failure. Fix the source mapping, then re-export.
