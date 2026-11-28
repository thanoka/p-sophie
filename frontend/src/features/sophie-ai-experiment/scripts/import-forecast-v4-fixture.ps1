param([Parameter(Mandatory=$true)][string]$SourceDirectory)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
function Read-Member([string]$Archive, [string]$Member) {
  $zip = [IO.Compression.ZipFile]::OpenRead((Join-Path $SourceDirectory $Archive))
  try {
    $entries = @($zip.Entries | Where-Object FullName -eq $Member)
    if ($entries.Count -ne 1) { throw "Expected exactly one $Member in $Archive" }
    $reader = [IO.StreamReader]::new($entries[0].Open())
    try { return $reader.ReadToEnd() } finally { $reader.Dispose() }
  } finally { $zip.Dispose() }
}
$resultZip = 'stocksophie_future_forecast_advice.zip'
$modelZip = 'stocksophie_v4_loss_tuning.zip'
$preparedZip = 'stocksophie_prepared_v4.zip'
$csv = Read-Member $resultZip 'forecast_future_weekly.csv'
$manifest = Read-Member $resultZip 'run_manifest.json' | ConvertFrom-Json
$modelInfo = Read-Member $modelZip 'model_info.json' | ConvertFrom-Json
$menus = Read-Member $preparedZip 'sheets/09_menu.csv' | ConvertFrom-Csv
$catalog = [ordered]@{}
foreach ($sku in @($csv | ConvertFrom-Csv | Select-Object -ExpandProperty menu_id -Unique | Sort-Object)) {
  $menu = @($menus | Where-Object sku_id -eq $sku)
  if ($menu.Count -ne 1) { throw "Missing or duplicate source menu SKU: $sku" }
  # The output is menu sales counts, not an ingredient/base/purchase unit.
  $catalog[$sku] = @{ unit = 'units'; name = $menu[0].sku_name }
}
$hashes = [ordered]@{}
foreach ($file in @($resultZip, $modelZip, $preparedZip, 'StockSophie_Future_Forecast_Suggest_Advice_V4.ipynb')) {
  $hashes[$file] = (Get-FileHash -Algorithm SHA256 -LiteralPath (Join-Path $SourceDirectory $file)).Hash.ToLowerInvariant()
}
$fixture = [ordered]@{
  label = 'Historical/Synthetic Demo'
  runId = 'stocksophie-future-forecast-advice-v4-demo'
  provenance = @{ sha256 = $hashes; menuSource = 'sheets/09_menu.csv'; unitMeaning = 'Menu sales count; no physical or ingredient unit conversion' }
  modelInfo = $modelInfo
  manifest = $manifest
  skuCatalog = $catalog
  csv = $csv
}
$outputPath = Join-Path (Split-Path $PSScriptRoot -Parent) 'forecastV4Fixture.json'
[IO.File]::WriteAllText($outputPath, ($fixture | ConvertTo-Json -Depth 12) + "`n", [Text.UTF8Encoding]::new($false))
Write-Output "Created browser fixture: $($catalog.Count) SKUs; source artifacts unchanged."
