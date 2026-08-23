[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$forbiddenNames = @(
    ".mcp.json",
    ".env.local"
)
$forbiddenExtensions = @(
    ".pdb",
    ".pyc",
    ".pfx",
    ".key",
    ".zip",
    ".cs",
    ".csproj",
    ".sln",
    ".slnx"
)
$violations = [System.Collections.Generic.List[string]]::new()
$binaryRoot = "plugin/tonghuasun-codex/payload/ths-plugin/"
$payloadManifestRelativePath = "plugin/tonghuasun-codex/payload/manifest.json"
$payloadReadmeRelativePath = "plugin/tonghuasun-codex/payload/README.md"

$candidatePaths = & git -C $repositoryRoot ls-files --cached --others --exclude-standard
if ($LASTEXITCODE -ne 0) {
    throw "无法读取 Git 公开文件清单。"
}

$candidatePaths | ForEach-Object {
        $relativePath = ([string]$_).Replace("\", "/")
        $fileName = Split-Path -Leaf $relativePath
        $extension = [IO.Path]::GetExtension($relativePath).ToLowerInvariant()
        if ($fileName -in $forbiddenNames -or $extension -in $forbiddenExtensions) {
            $violations.Add($relativePath)
        }
        if ($relativePath.StartsWith("server/", [StringComparison]::OrdinalIgnoreCase)) {
            $violations.Add($relativePath)
        }
        if ($extension -eq ".dll" -and -not $relativePath.StartsWith($binaryRoot, [StringComparison]::OrdinalIgnoreCase)) {
            $violations.Add($relativePath)
        }
        if ($relativePath -match "(^|[\\/])(\.secrets|node_modules|dist|bin|obj|__pycache__)([\\/]|$)") {
            $violations.Add($relativePath)
        }
        if ($relativePath.StartsWith("plugin/tonghuasun-codex/payload/", [StringComparison]::OrdinalIgnoreCase) -and
            $relativePath -ne $payloadManifestRelativePath -and
            $relativePath -ne $payloadReadmeRelativePath -and
            -not $relativePath.StartsWith($binaryRoot, [StringComparison]::OrdinalIgnoreCase)) {
            $violations.Add($relativePath)
        }
    }

$payloadManifestPath = Join-Path $repositoryRoot $payloadManifestRelativePath
$payloadManifest = Get-Content -LiteralPath $payloadManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$expectedPayloadFiles = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($entry in $payloadManifest.files) {
    $name = [string]$entry.name
    if ([string]::IsNullOrWhiteSpace($name) -or $name -ne [IO.Path]::GetFileName($name)) {
        $violations.Add("$payloadManifestRelativePath::$name")
        continue
    }

    [void]$expectedPayloadFiles.Add($name)
    $binaryPath = Join-Path $repositoryRoot "$binaryRoot$name"
    if (-not (Test-Path -LiteralPath $binaryPath -PathType Leaf)) {
        $violations.Add("$binaryRoot$name")
        continue
    }

    $file = Get-Item -LiteralPath $binaryPath
    $hash = (Get-FileHash -LiteralPath $binaryPath -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($file.Length -ne [long]$entry.size -or $hash -ne ([string]$entry.sha256).ToLowerInvariant()) {
        $violations.Add("$binaryRoot$name::校验不一致")
    }
}

$binaryDirectory = Join-Path $repositoryRoot $binaryRoot
Get-ChildItem -LiteralPath $binaryDirectory -File | ForEach-Object {
    if (-not $expectedPayloadFiles.Contains($_.Name)) {
        $violations.Add("$binaryRoot$($_.Name)::未登记")
    }
}

$binaryLicensePath = Join-Path $repositoryRoot "plugin/tonghuasun-codex/NATIVE_COMPONENT_LICENSE.md"
if (-not (Test-Path -LiteralPath $binaryLicensePath -PathType Leaf)) {
    $violations.Add("plugin/tonghuasun-codex/NATIVE_COMPONENT_LICENSE.md")
}

if ($violations.Count -gt 0) {
    $details = ($violations | Sort-Object -Unique) -join [Environment]::NewLine
    throw "公开仓库包含禁止文件：$([Environment]::NewLine)$details"
}

$manifestPath = Join-Path $repositoryRoot "plugin/tonghuasun-codex/.codex-plugin/plugin.json"
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($manifest.license -ne "AGPL-3.0-only") {
    throw "插件清单许可证必须是 AGPL-3.0-only。"
}
if ($manifest.interface.capabilities -notcontains "Write" -or $manifest.interface.capabilities -notcontains "Trading") {
    throw "插件清单必须披露写操作和交易能力。"
}

Write-Output "public_boundary_valid=true"
