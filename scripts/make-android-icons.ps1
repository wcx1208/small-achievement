# Generate Android launcher icons (4 preset suites) from scripts/icon-master.png via generate-icons.py
# Legacy orange "cheng" character generator has been completely retired.
$ErrorActionPreference = 'Stop'
$py = Join-Path $PSScriptRoot 'generate-icons.py'
python $py
if ($LASTEXITCODE -ne 0) {
  throw "Icon generation failed with exit code $LASTEXITCODE"
}
