param([string]$Wiki = "$PSScriptRoot/../../little-one")
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = Split-Path $PSScriptRoot
node "$PSScriptRoot/build.cjs"
if ($LASTEXITCODE) { throw 'Build failed' }
$version = (Get-Content "$root/plugin/manifest.json" -Raw | ConvertFrom-Json).version
$stage = Join-Path "$root/dist" ([guid]::NewGuid().ToString())
$bundle = "$stage/full/penn-$version"
$plugin = "$stage/standalone/penn"
New-Item -ItemType Directory -Path $bundle,$plugin | Out-Null
foreach ($file in 'main.js','manifest.json','styles.css') {
    Copy-Item "$root/dist/penn/$file" $plugin
}
foreach ($skill in 'penn-review','penn-setup') {
    $dest = "$bundle/$skill"
    New-Item -ItemType Directory "$dest/scripts" | Out-Null
    Copy-Item "$root/skills/$skill/SKILL.md" $dest
    Copy-Item "$root/skills/$skill/scripts/*.cjs" "$dest/scripts"
}
New-Item -ItemType Directory "$bundle/penn-setup/assets","$bundle/penn-setup/agents" | Out-Null
Copy-Item "$root/skills/penn-setup/agents/openai.yaml" "$bundle/penn-setup/agents"
Copy-Item $plugin "$bundle/penn-setup/assets" -Recurse
Set-Content "$bundle/VERSION" $version -Encoding ascii
foreach ($lang in 'zh','en') {
    $guide = Get-Content "$Wiki/$lang/penn.md" -Raw -Encoding utf8
    # This patch extends the matching 0.21.18 operating guide in the bundle only.
    if ($version -eq '0.22.11' -and !$guide.Contains("## Penn $version ") -and $guide.Contains('## Penn 0.21.18 ')) {
        $doc = if ($lang -eq 'zh') { 'guide.md' } else { 'guide.en.md' }
        $local = Get-Content "$root/docs/$doc" -Raw -Encoding utf8
        $section = [regex]::Match($local, '(?s)<!-- bundle:0\.22\.11 -->(.*?)<!-- /bundle -->')
        if (!$section.Success) { throw "Missing bundle notes ($lang)" }
        $guide = $guide.Replace('0.21.18',$version)
        $guide = $guide -replace '(?m)^(## Penn 0\.22\.11 [^\r\n]+)', ('$1' + "`n`n" + ($section.Groups[1].Value.Trim() -replace '(?m)^## ', '### '))
    }
    if (!$guide.Contains("## Penn $version ")) { throw "Guide version mismatch ($lang)" }
    $guide = ($guide -split '(?m)^## Penn ',2)[1]
    $guide = ($guide -split '(?m)^## ',2)[0]
    [IO.File]::WriteAllText("$bundle/GUIDE.$lang.md","# Penn " + $guide.TrimEnd() + "`n")
}
foreach ($kind in 'full','standalone') {
    $name = if ($kind -eq 'full') {"penn-$version"} else {"penn-obsidian-$version"}
    [IO.Compression.ZipFile]::CreateFromDirectory("$stage/$kind","$stage/$name.zip")
    Copy-Item "$stage/$name.zip" "$root/dist/$name.zip" -Force
    Write-Output "$root/dist/$name.zip"
}
