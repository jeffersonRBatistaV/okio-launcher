import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyTune, isKnownFormat, parseGpus, readTune, readVulkanDevice, tuneRows, undoTune } from '../src/main/eden-tune.ts'
import { EDEN_DEFAULTS, edenGpu, gpuTier, recommend } from '../src/shared/eden-tune.ts'

const GB = 1024 ** 3
const gpu = (name: string, vram: number | null = null) => ({ name, vram })

test('gpuTier: nivel por nombre', () => {
  const cases: [string, number][] = [
    ['NVIDIA GeForce RTX 4090', 4], ['NVIDIA GeForce RTX 3070 Laptop GPU', 4], ['NVIDIA GeForce RTX 3060 Ti', 3], ['NVIDIA GeForce RTX 5050', 3],
    ['NVIDIA GeForce RTX 2070 SUPER', 3], ['NVIDIA GeForce RTX 2080', 4], ['NVIDIA GeForce RTX 2050', 2],
    ['Quadro RTX 4000', 4], ['NVIDIA RTX A2000 Laptop GPU', 3], ['NVIDIA RTX 2000 Ada Generation', 3], ['NVIDIA RTX A500 Laptop GPU', 2],
    ['NVIDIA GeForce GTX 1660 Ti', 3], ['NVIDIA GeForce GTX 1650', 2], ['NVIDIA GeForce GTX 1060 6GB', 3], ['NVIDIA GeForce GTX 1050 Ti', 2],
    ['NVIDIA GeForce GTX 970', 3], ['NVIDIA GeForce GTX 660', 1], ['NVIDIA GeForce MX450', 2], ['NVIDIA GeForce MX150', 1], ['NVIDIA GeForce GT 1030', 1],
    ['NVIDIA Quadro T1000', 2], ['Quadro P620', 1], ['Quadro P4000', 3],
    ['AMD Radeon RX 9070 XT', 4], ['AMD Radeon RX 9060 XT', 3], ['AMD Radeon RX 7800 XT', 4], ['AMD Radeon RX 6600', 3], ['AMD Radeon RX 6500 XT', 2],
    ['AMD Radeon RX 5700 XT', 3], ['AMD Radeon RX 5500M', 2], ['Radeon RX 580 Series', 3], ['Radeon RX 560 Series', 2], ['Radeon RX 550', 1], ['Radeon RX Vega 56', 3],
    ['AMD Radeon(TM) 780M Graphics', 2], ['AMD Radeon 610M', 1], ['AMD Radeon(TM) 8060S Graphics', 3], ['AMD Radeon(TM) Graphics', 1], ['AMD Radeon(TM) Vega 8 Graphics', 1], ['AMD Radeon(TM) RX Vega 11 Graphics', 1],
    ['Intel(R) Arc(TM) A770 Graphics', 3], ['Intel(R) Arc(TM) B580 Graphics', 3], ['Intel(R) Arc(TM) A380 Graphics', 2], ['Intel(R) Arc(TM) 140V GPU (16GB)', 2],
    ['Intel(R) Iris(R) Xe Graphics', 2], ['Intel(R) UHD Graphics 630', 1], ['Intel(R) HD Graphics 4000', 1]
  ]
  for (const [name, tier] of cases) assert.equal(gpuTier(gpu(name)), tier, name)
})

test('gpuTier: si no reconoce el modelo, decide por memoria y a la baja', () => {
  assert.equal(gpuTier(gpu('AMD Radeon Futura', 16 * GB)), 3)
  assert.equal(gpuTier(gpu('AMD Radeon Futura', 4 * GB)), 2)
  assert.equal(gpuTier(gpu('AMD Radeon Futura')), 1)
})

test('edenGpu: mismo orden que Eden, sin pantallas virtuales', () => {
  const list = [gpu('Parsec Virtual Display Adapter'), gpu('Intel(R) UHD Graphics 630'), gpu('NVIDIA Quadro T1000')]
  assert.equal(edenGpu(list)?.name, 'NVIDIA Quadro T1000')
  assert.equal(edenGpu(list, 1)?.name, 'Intel(R) UHD Graphics 630')
  assert.equal(edenGpu([gpu('AMD Radeon(TM) Graphics'), gpu('AMD Radeon RX 7600')])?.name, 'AMD Radeon RX 7600')
  assert.equal(edenGpu([gpu('Microsoft Basic Display Adapter')]), null)
})

test('recommend: la resolución solo sube con gráfica alta y pantalla grande', () => {
  assert.equal(recommend(1, 1080).resolution_setup, '2')
  assert.deepEqual(recommend(2, 1080), { resolution_setup: '3', use_docked_mode: '0', scaling_filter: '6', gpu_accuracy: '0', use_asynchronous_shaders: 'true', use_vsync: '2' })
  assert.equal(recommend(3, 1080).use_docked_mode, '1')
  assert.equal(recommend(3, 1080).scaling_filter, '1')
  assert.equal(recommend(4, 1080).resolution_setup, '3')
  assert.equal(recommend(4, 1440).resolution_setup, '6')
})

const INI = [
  '[Renderer]', 'resolution_setup\\default=true', 'resolution_setup=3', 'scaling_filter\\default=false', 'scaling_filter=4',
  'gpu_accuracy\\default=true', 'gpu_accuracy=1', 'use_asynchronous_shaders\\default=true', 'use_asynchronous_shaders=false',
  'use_vsync\\default=true', 'use_vsync=2', 'dma_accuracy\\default=false', 'dma_accuracy=2', 'vertex_input_dynamic_state\\default=true', 'vertex_input_dynamic_state=true', '',
  '[System]', 'use_docked_mode\\default=true', 'use_docked_mode=1', '', '[UI]', 'theme=dark', ''
].join('\r\n')

test('applyTune y undoTune: ida y vuelta sin tocar el resto', () => {
  const target = recommend(2, 1080)
  assert.deepEqual(tuneRows(INI, target).map((r) => r.key), ['use_docked_mode', 'scaling_filter', 'gpu_accuracy', 'use_asynchronous_shaders'])
  const { text, undo } = applyTune(INI, target, 'a', null)
  assert.deepEqual(readTune(text), target)
  assert.ok(text.includes('use_docked_mode\\default=false\r\nuse_docked_mode=0'))
  assert.ok(text.includes('dma_accuracy=2') && text.includes('theme=dark'))
  assert.equal(undoTune(text, undo), INI)
})

test('undoTune: respeta lo cambiado a mano después', () => {
  const { text, undo } = applyTune(INI, recommend(2, 1080), 'a', null)
  const back = undoTune(text.replace('scaling_filter=6', 'scaling_filter=2'), undo)
  assert.equal(readTune(back).scaling_filter, '2')
  assert.equal(readTune(back).use_docked_mode, '1')
})

test('aplicar dos veces: se deshace hasta lo que había al principio', () => {
  const a = applyTune(INI, recommend(2, 1080), 'a', null)
  const b = applyTune(a.text, recommend(4, 1440), 'a', a.undo)
  assert.deepEqual(readTune(undoTune(b.text, b.undo)), readTune(INI))
})

test('Eden recién instalado: sin fichero, se crean solo las líneas necesarias', () => {
  const { text, undo } = applyTune('', recommend(1, 1080), 'a', null)
  assert.deepEqual(readTune(text), recommend(1, 1080))
  assert.deepEqual(readTune(undoTune(text, undo)), EDEN_DEFAULTS)
})

test('isKnownFormat: rechaza versiones con otros números', () => {
  assert.equal(isKnownFormat(INI, null), true)
  assert.equal(isKnownFormat(INI, 'v0.0.3'), false)
  assert.equal(isKnownFormat(INI.replace('resolution_setup=3', 'resolution_setup=2'), 'v0.9.0'), false)
  assert.equal(isKnownFormat(INI.replace(/vertex_input.*\r\n/g, ''), null), false)
  assert.equal(isKnownFormat('', 'v0.2.1'), true)
  assert.equal(isKnownFormat('', null), false)
})

test('readVulkanDevice y parseGpus', () => {
  assert.equal(readVulkanDevice(INI), 0)
  assert.equal(readVulkanDevice('[Renderer]\nvulkan_device\\default=false\nvulkan_device=1'), 1)
  assert.deepEqual(parseGpus('[{"name":"X","vram":5},{"name":"Y","vram":null},{"name":""}]'), [gpu('X', 5), gpu('Y')])
  assert.deepEqual(parseGpus('nada'), [])
})
