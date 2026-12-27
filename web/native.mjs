import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const platform = process.argv[2];
if (!["ios", "android"].includes(platform))
  throw Error("Specify ios or android");
if (!existsSync("dist/rules.wasm")) throw Error("Run npm run build first");
const cap = (cmd) => execFileSync("cap", [cmd, platform], { stdio: "inherit" });
if (!existsSync(platform)) cap("add");
else cap("sync");

const version = JSON.parse(readFileSync("package.json", "utf8")).version.split(
  "-",
)[0];
const artwork = "../packaging/cines-icon.svg";
async function png(path, size, background, scale = 1) {
  const image = await sharp(artwork, { density: 400 })
    .resize(Math.round(size * scale))
    .png()
    .toBuffer();
  await sharp({
    create: { width: size, height: size, channels: 4, background },
  })
    .composite([{ input: image }])
    .png()
    .toFile(path);
}
function update(file, regex, value) {
  const original = readFileSync(file, "utf8");
  if (!regex.test(original)) throw Error("Check template " + file);
  writeFileSync(file, original.replace(regex, value));
}
const cream = "#f7f6ef";
if (platform === "android") {
  const root = "android/app/src/main/res";
  for (const [density, size] of Object.entries({
    mdpi: 48,
    hdpi: 72,
    xhdpi: 96,
    xxhdpi: 144,
    xxxhdpi: 192,
  })) {
    const path = root + "/mipmap-" + density + "/ic_launcher";
    for (const suffix of ["", "_round"])
      await png(path + suffix + ".png", size, "transparent");
    await png(path + "_foreground.png", size * 2.25, "transparent", 0.57);
  }
  for (const folder of readdirSync(root)) {
    const file = root + "/" + folder + "/splash.png";
    if (existsSync(file)) await png(file, 512, cream, 0.22);
  }
  update(
    "android/app/build.gradle",
    /versionName "[^"]+"/,
    'versionName "' + version + '-test.1"',
  );
  update(
    "android/app/build.gradle",
    /versionCode [0-9]+/,
    "versionCode 2050001",
  );
} else {
  const path = "ios/App/App/Assets.xcassets/";
  const icon = path + "AppIcon.appiconset/AppIcon-512@2x.png";
  await sharp(artwork, { density: 300 })
    .resize(1024)
    .flatten({ background: cream })
    .png()
    .toFile(icon);
  for (const name of readdirSync(path + "Splash.imageset").filter((name) =>
    name.endsWith(".png"),
  ))
    await png(path + "Splash.imageset/" + name, 1536, cream, 0.15);
  update(
    "ios/App/App.xcodeproj/project.pbxproj",
    /MARKETING_VERSION = [^;]+;/g,
    "MARKETING_VERSION = " + version + ";",
  );
}
