const fs = require('node:fs');
const path = require('node:path');
const ResEdit = require('resedit');

module.exports = async function afterPack(context) {
  if (context.electronPlatformName !== 'win32') return;

  const productFilename = context.packager?.appInfo?.productFilename || 'UNRENDERED LAUNCHER';
  const exePath = path.join(context.appOutDir, `${productFilename}.exe`);
  const iconPath = path.resolve(context.packager.projectDir, 'assets', 'icon.ico');

  if (!fs.existsSync(exePath)) {
    throw new Error(`[afterPack] Executable not found: ${exePath}`);
  }
  if (!fs.existsSync(iconPath)) {
    throw new Error(`[afterPack] Icon file not found: ${iconPath}`);
  }

  const exeData = fs.readFileSync(exePath);
  const exe = ResEdit.NtExecutable.from(exeData, { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(exe);

  const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(iconPath));
  const existingGroups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const iconGroupId = existingGroups[0]?.id ?? 1;
  const iconLang = existingGroups[0]?.lang ?? 1033;

  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    iconGroupId,
    iconLang,
    iconFile.icons.map((item) => item.data)
  );

  const rawVersion = String(context.packager?.appInfo?.version || '2.5.0');
  const [maj = 2, min = 5, pat = 0] = rawVersion.split('.').map((n) => parseInt(n, 10) || 0);

  const viList = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  if (viList.length > 0) {
    const vi = viList[0];
    const langs = vi.getAllLanguagesForStringValues();
    const langObj = langs[0] || { lang: 1033, codepage: 1200 };
    vi.setFileVersion(maj, min, pat, 0, langObj.lang);
    vi.setProductVersion(maj, min, pat, 0, langObj.lang);
    vi.setStringValues(langObj, {
      FileDescription: 'UNRENDERED LAUNCHER — Modern Windows PC Game Launcher',
      ProductName: productFilename,
      OriginalFilename: `${productFilename}.exe`,
      InternalName: productFilename,
      CompanyName: 'UNRENDERED',
    });
    vi.outputToResourceEntries(res.entries);
  }

  res.outputResource(exe);
  const outBuf = Buffer.from(exe.generate());
  const tmpPath = `${exePath}.tmp`;
  fs.writeFileSync(tmpPath, outBuf);
  fs.renameSync(tmpPath, exePath);
  console.log(`  • [afterPack] Embedded UNRENDERED icon & version info into ${path.basename(exePath)}`);
};
