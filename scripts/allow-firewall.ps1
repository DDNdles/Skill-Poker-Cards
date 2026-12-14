param(
  [int]$Port = 2567,
  [switch]$Remove
)

$ruleName = "Skill-Poker-Cards LAN (TCP $Port)"

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Host "需要管理员权限来配置 Windows 防火墙，请右键 PowerShell 选择「以管理员身份运行」后重试：" -ForegroundColor Yellow
  Write-Host "  powershell -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Port $Port" -ForegroundColor Cyan
  exit 1
}

$existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue

if ($Remove) {
  if ($existing) {
    Remove-NetFirewallRule -DisplayName $ruleName
    Write-Host "已移除防火墙入站规则: $ruleName" -ForegroundColor Green
  } else {
    Write-Host "未找到规则: $ruleName" -ForegroundColor Gray
  }
  exit 0
}

if ($existing) {
  Remove-NetFirewallRule -DisplayName $ruleName
}

New-NetFirewallRule `
  -DisplayName $ruleName `
  -Direction Inbound `
  -Action Allow `
  -Protocol TCP `
  -LocalPort $Port `
  -Profile Private,Domain,Public | Out-Null

Write-Host "已放行 Windows 防火墙 TCP 端口 $Port（规则名: $ruleName）" -ForegroundColor Green
Write-Host "测试结束后可随时关闭：.\scripts\allow-firewall.ps1 -Port $Port -Remove" -ForegroundColor Gray
