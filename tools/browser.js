import {chromium} from 'playwright'

// Keep captures, benchmarks and integration tests on the same WebGPU
// backend. Opt into SwiftShader explicitly on hosts with no physical GPU.
export function launchBrowser({headless=true}={}) {
  return chromium.launch({
    headless,
    executablePath: process.env.CHROME,
    args: process.env.SOFTWARE ? [
      '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--disable-vulkan-surface',
      '--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
      '--ignore-gpu-blocklist', '--use-gl=angle'
    ] : []
  })
}
