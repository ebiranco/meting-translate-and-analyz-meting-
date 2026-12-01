# Generate the Tauri icon set (PNG + ICO) without external dependencies.
#
#   powershell -ExecutionPolicy Bypass -File scripts/generate-icons.ps1
#
# Output: apps/desktop/src-tauri/icons

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot "..\apps\desktop\src-tauri\icons"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function New-RoundedPath([single]$w, [single]$h, [single]$r) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = $r * 2
    $path.AddArc(0, 0, $d, $d, 180, 90)
    $path.AddArc($w - $d, 0, $d, $d, 270, 90)
    $path.AddArc($w - $d, $h - $d, $d, $d, 0, 90)
    $path.AddArc(0, $h - $d, $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}

function New-IconBitmap([int]$size) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.Clear([System.Drawing.Color]::Transparent)

    $radius = [single]($size * 0.22)
    $path = New-RoundedPath $size $size $radius
    $rect = New-Object System.Drawing.RectangleF(0, 0, $size, $size)
    $brush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
        $rect,
        [System.Drawing.Color]::FromArgb(255, 30, 27, 75),
        [System.Drawing.Color]::FromArgb(255, 8, 15, 30),
        [System.Drawing.Drawing2D.LinearGradientMode]::ForwardDiagonal
    )
    $g.FillPath($brush, $path)

    # Waveform bars centered in the tile.
    $barWidth = $size * 0.085
    $gap = $size * 0.052
    $total = (5 * $barWidth) + (4 * $gap)
    $startX = ($size - $total) / 2
    $ratios = @(0.24, 0.46, 0.72, 0.46, 0.24)
    $colors = @(
        [System.Drawing.Color]::FromArgb(255, 129, 140, 248),
        [System.Drawing.Color]::FromArgb(255, 165, 180, 252),
        [System.Drawing.Color]::FromArgb(255, 103, 232, 249),
        [System.Drawing.Color]::FromArgb(255, 165, 180, 252),
        [System.Drawing.Color]::FromArgb(255, 129, 140, 248)
    )

    for ($i = 0; $i -lt 5; $i++) {
        $barHeight = $size * $ratios[$i]
        $x = $startX + ($i * ($barWidth + $gap))
        $y = ($size - $barHeight) / 2
        $barRect = New-Object System.Drawing.RectangleF($x, $y, $barWidth, $barHeight)
        $barPath = New-RoundedPath $barWidth $barHeight ([single]($barWidth / 2))
        $matrix = New-Object System.Drawing.Drawing2D.Matrix
        $matrix.Translate($x, $y)
        $barPath.Transform($matrix)
        $barBrush = New-Object System.Drawing.SolidBrush($colors[$i])
        $g.FillPath($barBrush, $barPath)
        $barBrush.Dispose()
        $barPath.Dispose()
        $matrix.Dispose()
    }

    $g.Dispose()
    $path.Dispose()
    $brush.Dispose()
    return $bmp
}

function Save-Png([System.Drawing.Bitmap]$bitmap, [string]$name) {
    $target = Join-Path $outDir $name
    $bitmap.Save($target, [System.Drawing.Imaging.ImageFormat]::Png)
    Write-Host "wrote $target"
}

$sizes = @(16, 24, 32, 48, 64, 128, 256, 512)
$buffers = @{}

foreach ($size in $sizes) {
    $bitmap = New-IconBitmap $size
    $memory = New-Object System.IO.MemoryStream
    $bitmap.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)
    $buffers[$size] = $memory.ToArray()
    $memory.Dispose()
    $bitmap.Dispose()
}

Save-Png (New-IconBitmap 32) "32x32.png"
Save-Png (New-IconBitmap 128) "128x128.png"
Save-Png (New-IconBitmap 256) "128x128@2x.png"
Save-Png (New-IconBitmap 512) "icon.png"

# Multi-resolution ICO with PNG-compressed entries (Vista+).
$icoSizes = @(16, 24, 32, 48, 64, 128, 256)
$icoPath = Join-Path $outDir "icon.ico"
$stream = [System.IO.File]::Create($icoPath)
$writer = New-Object System.IO.BinaryWriter($stream)

$writer.Write([UInt16]0)                 # reserved
$writer.Write([UInt16]1)                 # type: icon
$writer.Write([UInt16]$icoSizes.Count)   # image count

$offset = 6 + (16 * $icoSizes.Count)
foreach ($size in $icoSizes) {
    $data = $buffers[$size]
    $dimension = if ($size -ge 256) { 0 } else { $size }
    $writer.Write([byte]$dimension)      # width
    $writer.Write([byte]$dimension)      # height
    $writer.Write([byte]0)               # palette
    $writer.Write([byte]0)               # reserved
    $writer.Write([UInt16]1)             # color planes
    $writer.Write([UInt16]32)            # bits per pixel
    $writer.Write([UInt32]$data.Length)  # image size
    $writer.Write([UInt32]$offset)       # image offset
    $offset += $data.Length
}

foreach ($size in $icoSizes) {
    $writer.Write($buffers[$size])
}

$writer.Flush()
$writer.Dispose()
$stream.Dispose()
Write-Host "wrote $icoPath"
