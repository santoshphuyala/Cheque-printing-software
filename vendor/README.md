# Vendored dependencies

These files are copied unmodified from the published npm packages so the app runs
offline and does not execute third-party code from a CDN in a page that holds bank,
account and payee data.

| File | Package | Version | License |
| --- | --- | --- | --- |
| `bootstrap.min.css` | [`bootstrap`](https://www.npmjs.com/package/bootstrap) | 5.3.0 | MIT |
| `jspdf.umd.min.js` | [`jspdf`](https://www.npmjs.com/package/jspdf) | 2.5.1 | MIT |
| `xlsx.full.min.js` | [`xlsx`](https://www.npmjs.com/package/xlsx) | 0.18.5 | Apache-2.0 |
| `jspdf.plugin.autotable.min.js` | [`jspdf-autotable`](https://www.npmjs.com/package/jspdf-autotable) | 3.5.23 | MIT |

Full license texts are in `licenses/`.

## Checksums

```
d6c26a486b0fa17bb96dba27f62eacd3beae69fa52d578b80ae73d615a4fb2c9  jspdf.plugin.autotable.min.js
98ccf17aa10c20bb1301762618fcc9b6ab3a4e7f26b6071d64d0b41154df3875  jspdf.umd.min.js
c9506197caf809a075b6dee1da0d36fb19da7158ffe8a88e7b0c96c5d8623c99  xlsx.full.min.js
7f1d37f0d90b6385354c2ac10e2bb91563c46bd7a266ed351222ebcac8496c2a  bootstrap.min.css
```

Verify with `sha256sum vendor/*.js vendor/*.css`.

## Updating a dependency

```bash
npm pack jspdf@<version>            # downloads jspdf-<version>.tgz
tar xzf jspdf-<version>.tgz
cp package/dist/jspdf.umd.min.js vendor/
sha256sum vendor/jspdf.umd.min.js   # update the checksum above
```

Then update the script/link URL in `index.html`, load the app and run a test print plus
the PDF and Excel exports before committing.

Source maps are not shipped; the trailing `sourceMappingURL` comments in the minified
files therefore point at files that do not exist. That only affects devtools and can be
ignored.
