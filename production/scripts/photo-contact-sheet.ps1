$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$manifest = [Console]::In.ReadToEnd() | ConvertFrom-Json
$root = Split-Path (Get-Location).Path -Parent
$output = Join-Path $root 'dist/photo-review'
New-Item -ItemType Directory -Path $output -Force | Out-Null
$width = 1800
$margin = 48
$gap = 24
$columns = 3
$cardWidth = 552
$cardHeight = 390
$headerHeight = 200
$rows = [int][Math]::Ceiling($manifest.photos.Count / $columns)
$footerTop = $headerHeight + $rows * ($cardHeight + $gap)
$height = $footerTop + 590
$bitmap = New-Object System.Drawing.Bitmap $width, $height
$canvas = [System.Drawing.Graphics]::FromImage($bitmap)
$canvas.SmoothingMode = 'AntiAlias'
$canvas.TextRenderingHint = 'AntiAliasGridFit'
$canvas.InterpolationMode = 'HighQualityBicubic'
$background = [System.Drawing.ColorTranslator]::FromHtml('#f1f3ef')
$canvas.Clear($background)
$ink = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#142b24'))
$muted = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#4b5852'))
$white = [System.Drawing.Brushes]::White
$yellow = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#fff000'))
$heading = New-Object System.Drawing.Font 'Segoe UI', 44, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
$title = New-Object System.Drawing.Font 'Segoe UI', 25, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
$body = New-Object System.Drawing.Font 'Segoe UI', 22, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
$small = New-Object System.Drawing.Font 'Segoe UI', 18, ([System.Drawing.FontStyle]::Regular), ([System.Drawing.GraphicsUnit]::Pixel)
$badge = New-Object System.Drawing.Font 'Segoe UI', 32, ([System.Drawing.FontStyle]::Bold), ([System.Drawing.GraphicsUnit]::Pixel)
$canvas.DrawString('PHOTO REWORK / REPLACEMENT GUIDE', $heading, $ink, 48, 34)
$canvas.DrawString("$($manifest.photos.Count) photo placements / 19 pages / branch: photo-rework", $body, $muted, 50, 102)
$canvas.DrawString('Number = page. Letter = photo. Send replacement images with their IDs (example: 1A).', $body, $muted, 50, 140)
try {
  for ($index = 0; $index -lt $manifest.photos.Count; $index++) {
    $photo = $manifest.photos[$index]
    if ($photo.src -notmatch '^/assets/[a-zA-Z0-9_.-]+$') { throw "Unsupported local photo source: $($photo.src)" }
    $left = $margin + ($index % $columns) * ($cardWidth + $gap)
    $top = $headerHeight + [Math]::Floor($index / $columns) * ($cardHeight + $gap)
    $canvas.FillRectangle($white, $left, $top, $cardWidth, $cardHeight)
    $imagePath = Join-Path (Join-Path $root 'public') $photo.src.TrimStart('/')
    $image = [System.Drawing.Image]::FromFile($imagePath)
    try {
      $scale = [Math]::Min($cardWidth / $image.Width, 250 / $image.Height)
      $imageWidth = [int]($image.Width * $scale)
      $imageHeight = [int]($image.Height * $scale)
      $canvas.FillRectangle($ink, $left, $top, $cardWidth, 250)
      $rectangle = New-Object System.Drawing.Rectangle ([int]($left + ($cardWidth - $imageWidth) / 2)), ([int]($top + (250 - $imageHeight) / 2)), $imageWidth, $imageHeight
      $canvas.DrawImage($image, $rectangle)
    } finally { $image.Dispose() }
    $canvas.FillRectangle($yellow, ($left + 12), ($top + 12), 100, 50)
    $canvas.DrawString($photo.id, $badge, $ink, ($left + 22), ($top + 15))
    $canvas.DrawString($photo.page, $title, $ink, ($left + 16), ($top + 262))
    $canvas.DrawString($photo.path, $small, $muted, ($left + 16), ($top + 302))
    $canvas.DrawString("Photo $($photo.position) on page / $([IO.Path]::GetFileName($photo.src))", $small, $muted, ($left + 16), ($top + 340))
  }
  $canvas.DrawString("No photos: $($manifest.emptyPages). Brand logos are excluded.", $body, $ink, 48, $footerTop)
  $canvas.DrawString('Same image in different locations has separate IDs. Thumbnails fit without cropping.', $body, $muted, 48, ($footerTop + 38))
  $canvas.DrawString('PHOTO CREDITS / Original sources and permissions', $title, $ink, 48, ($footerTop + 94))
  $creditTop = $footerTop + 140
  foreach ($credit in $manifest.credits) {
    $text = "$($credit.file) / $($credit.author) / $($credit.license)`n$($credit.source)`nLicense: $($credit.licenseUrl)"
    $rectangle = New-Object System.Drawing.RectangleF 48, $creditTop, 1704, 102
    $canvas.DrawString($text, $small, $muted, $rectangle)
    $creditTop += 104
  }
  foreach ($extension in @('png', 'jpg')) {
    $path = Join-Path $output "tyson-photo-guide.$extension"
    $format = if ($extension -eq 'png') { [System.Drawing.Imaging.ImageFormat]::Png } else { [System.Drawing.Imaging.ImageFormat]::Jpeg }
    $bitmap.Save($path, $format)
    Write-Output $path
  }
} finally {
  $canvas.Dispose()
  $bitmap.Dispose()
  foreach ($resource in @($ink, $muted, $yellow, $heading, $title, $body, $small, $badge)) { $resource.Dispose() }
}
