Add-Type -AssemblyName System.Drawing

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$res = Join-Path $root 'android/app/src/main/res'
$logo = [xml](Get-Content -Raw (Join-Path $root 'public/icons/icon-512.svg'))
$tokens = Get-Content -Raw (Join-Path $root 'src/design-system/tokens.css')
$null = $tokens -match '--c-page:\s*(#[0-9a-fA-F]{6})'
$pageBackground = [System.Drawing.ColorTranslator]::FromHtml($Matches[1])
$viewBox = $logo.DocumentElement.GetAttribute('viewBox') -split '\s+'
$viewBoxWidth = [single]::Parse($viewBox[2], [Globalization.CultureInfo]::InvariantCulture)
$rectangles = $logo.SelectNodes("//*[local-name()='rect']")
$backgroundRect = $rectangles[0]
$markRect = $rectangles[1]
$cross = $logo.SelectSingleNode("//*[local-name()='path']")
$circle = $logo.SelectSingleNode("//*[local-name()='circle']")
$null = $cross.GetAttribute('d') -match '^M(?<x1>\d+) (?<y1>\d+)h(?<h>\d+)M(?<x2>\d+) (?<y2>\d+)v(?<v>\d+)$'
$crossGeometry = @{} + $Matches
$spruce = [System.Drawing.ColorTranslator]::FromHtml($markRect.GetAttribute('fill'))
$stroke = [System.Drawing.ColorTranslator]::FromHtml($cross.GetAttribute('stroke'))
$circleColor = [System.Drawing.ColorTranslator]::FromHtml($circle.GetAttribute('fill'))
$strokeWidth = [single]::Parse($cross.GetAttribute('stroke-width'), [Globalization.CultureInfo]::InvariantCulture)
$circleRadius = [single]::Parse($circle.GetAttribute('r'), [Globalization.CultureInfo]::InvariantCulture)
$circleX = [single]::Parse($circle.GetAttribute('cx'), [Globalization.CultureInfo]::InvariantCulture)
$circleY = [single]::Parse($circle.GetAttribute('cy'), [Globalization.CultureInfo]::InvariantCulture)
$scaleModes = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias

function Get-Value($node, [string]$attribute) {
    $value = $node.GetAttribute($attribute)
    if ([string]::IsNullOrEmpty($value)) { return [single]0 }
    return [single]::Parse($value, [Globalization.CultureInfo]::InvariantCulture)
}

function New-Graphics([int]$width, [int]$height) {
    $bitmap = [System.Drawing.Bitmap]::new($width, $height, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    $graphics.SmoothingMode = $scaleModes
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
    return ,@($bitmap, $graphics)
}

function Draw-RoundedRectangle($graphics, [System.Drawing.Color]$color, [single]$x, [single]$y, [single]$width, [single]$height, [single]$radius) {
    $diameter = $radius * 2
    $path = [System.Drawing.Drawing2D.GraphicsPath]::new()
    $path.AddArc($x, $y, $diameter, $diameter, 180, 90)
    $path.AddArc($x + $width - $diameter, $y, $diameter, $diameter, 270, 90)
    $path.AddArc($x + $width - $diameter, $y + $height - $diameter, $diameter, $diameter, 0, 90)
    $path.AddArc($x, $y + $height - $diameter, $diameter, $diameter, 90, 90)
    $path.CloseFigure()
    $brush = [System.Drawing.SolidBrush]::new($color)
    $graphics.FillPath($brush, $path)
    $brush.Dispose()
    $path.Dispose()
}

function Draw-Mark($graphics, [single]$left, [single]$top, [single]$size) {
    $unit = $size / (Get-Value $markRect 'width')
    $tileX = Get-Value $markRect 'x'
    $tileY = Get-Value $markRect 'y'
    Draw-RoundedRectangle $graphics $spruce $left $top $size $size ((Get-Value $markRect 'rx') * $unit)
    $pen = [System.Drawing.Pen]::new($stroke, $strokeWidth * $unit)
    $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Square
    $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Square
    $graphics.DrawLine($pen, $left + (([single]$crossGeometry.x1 - $tileX) * $unit), $top + (([single]$crossGeometry.y1 - $tileY) * $unit), $left + (([single]$crossGeometry.x1 + [single]$crossGeometry.h - $tileX) * $unit), $top + (([single]$crossGeometry.y1 - $tileY) * $unit))
    $graphics.DrawLine($pen, $left + (([single]$crossGeometry.x2 - $tileX) * $unit), $top + (([single]$crossGeometry.y2 - $tileY) * $unit), $left + (([single]$crossGeometry.x2 - $tileX) * $unit), $top + (([single]$crossGeometry.y2 + [single]$crossGeometry.v - $tileY) * $unit))
    $pen.Dispose()
    $brush = [System.Drawing.SolidBrush]::new($circleColor)
    $graphics.FillEllipse($brush, $left + (($circleX - $tileX - $circleRadius) * $unit), $top + (($circleY - $tileY - $circleRadius) * $unit), 2 * $circleRadius * $unit, 2 * $circleRadius * $unit)
    $brush.Dispose()
}

function Save-LauncherImage([string]$path, [int]$size, [bool]$foregroundOnly) {
    $pair = New-Graphics $size $size
    $bitmap, $graphics = $pair
    try {
        if (-not $foregroundOnly) {
            $scale = $size / $viewBoxWidth
            Draw-RoundedRectangle $graphics $pageBackground ((Get-Value $backgroundRect 'x') * $scale) ((Get-Value $backgroundRect 'y') * $scale) ((Get-Value $backgroundRect 'width') * $scale) ((Get-Value $backgroundRect 'height') * $scale) ((Get-Value $backgroundRect 'rx') * $scale)
            Draw-Mark $graphics ((Get-Value $markRect 'x') * $scale) ((Get-Value $markRect 'y') * $scale) ((Get-Value $markRect 'width') * $scale)
        } else {
            $markSize = $size * (Get-Value $markRect 'width') / $viewBoxWidth
            Draw-Mark $graphics (($size - $markSize) / 2) (($size - $markSize) / 2) $markSize
        }
        $bitmap.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $graphics.Dispose()
        $bitmap.Dispose()
    }
}

$mipmapSizes = @{ mdpi = 48; hdpi = 72; xhdpi = 96; xxhdpi = 144; xxxhdpi = 192 }
foreach ($density in $mipmapSizes.Keys) {
    $directory = Join-Path $res "mipmap-$density"
    $size = $mipmapSizes[$density]
    Save-LauncherImage (Join-Path $directory 'ic_launcher.png') $size $false
    Save-LauncherImage (Join-Path $directory 'ic_launcher_round.png') $size $false
    Save-LauncherImage (Join-Path $directory 'ic_launcher_foreground.png') $size $true
}

Get-ChildItem $res -Recurse -Filter splash.png | ForEach-Object {
    $source = [System.Drawing.Image]::FromFile($_.FullName)
    $width, $height = $source.Width, $source.Height
    $source.Dispose()
    $pair = New-Graphics $width $height
    $bitmap, $graphics = $pair
    try {
        $brush = [System.Drawing.SolidBrush]::new($pageBackground)
        $graphics.FillRectangle($brush, 0, 0, $width, $height)
        $brush.Dispose()
        $markSize = [Math]::Min($width, $height) * 0.20
        Draw-Mark $graphics (($width - $markSize) / 2) (($height - $markSize) / 2) $markSize
        $bitmap.Save($_.FullName, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $graphics.Dispose()
        $bitmap.Dispose()
    }
}

Write-Output 'Generated Android launcher and splash PNG assets from the Meridian mark geometry.'
