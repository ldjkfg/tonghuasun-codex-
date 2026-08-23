[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$forbiddenNames = @(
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
$pluginRootRelativePath = "plugins/tonghuasun-codex"
$mcpConfigRelativePath = "$pluginRootRelativePath/.mcp.json"
$binaryRoot = "$pluginRootRelativePath/payload/ths-plugin/"
$payloadManifestRelativePath = "$pluginRootRelativePath/payload/manifest.json"
$payloadReadmeRelativePath = "$pluginRootRelativePath/payload/README.md"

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
        if ($fileName -eq ".mcp.json" -and $relativePath -ne $mcpConfigRelativePath) {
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
        if ($relativePath.StartsWith("$pluginRootRelativePath/payload/", [StringComparison]::OrdinalIgnoreCase) -and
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

$binaryLicensePath = Join-Path $repositoryRoot "$pluginRootRelativePath/NATIVE_COMPONENT_LICENSE.md"
if (-not (Test-Path -LiteralPath $binaryLicensePath -PathType Leaf)) {
    $violations.Add("$pluginRootRelativePath/NATIVE_COMPONENT_LICENSE.md")
}

$mcpConfigPath = Join-Path $repositoryRoot $mcpConfigRelativePath
$mcpConfigText = Get-Content -LiteralPath $mcpConfigPath -Raw -Encoding UTF8
$mcpConfig = $mcpConfigText | ConvertFrom-Json
$mcpServer = $mcpConfig.mcpServers.tonghuasun
if ($mcpServer.type -ne "http" -or
    $mcpServer.url -ne "http://127.0.0.1:17180/mcp" -or
    $mcpServer.http_headers.'X-Tonghuasun-Codex-Token' -ne "CONFIGURE_REQUIRED" -or
    $mcpConfigText -match "(?i)\b[a-f0-9]{64}\b") {
    $violations.Add("$mcpConfigRelativePath::必须是无真实令牌的本机安装占位配置")
}

$marketplaceRelativePath = ".agents/plugins/marketplace.json"
$marketplacePath = Join-Path $repositoryRoot $marketplaceRelativePath
$marketplace = Get-Content -LiteralPath $marketplacePath -Raw -Encoding UTF8 | ConvertFrom-Json
$marketplacePlugin = @($marketplace.plugins) | Where-Object name -eq "tonghuasun-codex" | Select-Object -First 1
if ($marketplace.name -ne "tonghuasun-codex" -or
    $marketplacePlugin.source.source -ne "local" -or
    $marketplacePlugin.source.path -ne "./plugins/tonghuasun-codex" -or
    $marketplacePlugin.policy.installation -ne "AVAILABLE" -or
    $marketplacePlugin.policy.authentication -ne "ON_INSTALL" -or
    $marketplacePlugin.category -ne "Finance") {
    $violations.Add("$marketplaceRelativePath::插件市场入口无效")
}

if ($violations.Count -gt 0) {
    $details = ($violations | Sort-Object -Unique) -join [Environment]::NewLine
    throw "公开仓库包含禁止文件：$([Environment]::NewLine)$details"
}

$manifestPath = Join-Path $repositoryRoot "$pluginRootRelativePath/.codex-plugin/plugin.json"
$manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($manifest.license -ne "AGPL-3.0-only") {
    throw "插件清单许可证必须是 AGPL-3.0-only。"
}
if ($manifest.interface.capabilities -notcontains "Write" -or $manifest.interface.capabilities -notcontains "Trading") {
    throw "插件清单必须披露写操作和交易能力。"
}

Write-Output "public_boundary_valid=true"
