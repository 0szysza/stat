import { cp, mkdir } from 'node:fs/promises';
import { versionAssets } from './version-assets.mjs';
const out=process.env.OUT_DIR||'_site';await mkdir(out,{recursive:true});
for(const name of ['index.html','contact.js','favicon.svg','styles.css','app.js','dashboard-ui.mjs','profile-state.mjs','stat-panel.mjs','calc.mjs','amounts.mjs','restock.js','restock.mjs','date-picker.mjs','number-controls.mjs','roblox-avatar.mjs','sort-menu.mjs','hatches','bubble','rebirth','restock'])await cp(name,out+'/'+name,{recursive:true});
await versionAssets(out);
