// Run after building. Exercise the real popup and preload without opening Google Messages.
const { app, BrowserWindow, ipcMain } = require('electron')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { resolve } = require('node:path')

app.setPath('userData', resolve(__dirname, '../release/popup-test-profile'))

async function test() {
  const win = new BrowserWindow({
    width: 380, height: 10, show: false, frame: false, transparent: true,
    skipTaskbar: true, opacity: 0,
    webPreferences: { preload: resolve(__dirname, '../out/preload/popup.js'), sandbox: true }
  })
  win.setIgnoreMouseEvents(true)
  const page = win.webContents
  const replies = []
  ipcMain.handle('popup:reply', (_, reply) => {
    replies.push(reply)
    return { ok: true }
  })
  ipcMain.on('popup:resize', (_, height) => {
    win.setSize(380, height)
    if (!win.isVisible()) win.showInactive()
  })
  ipcMain.on('popup:empty', () => win.hide())
  await win.loadFile(resolve(__dirname, '../out/renderer/popup/index.html'))
  page.send('popup:settings', { sound: false, popupSeconds: 2 })

  for (const [id, sender] of [[1, 'Alex'], [2, 'Alex'], [3, 'Sam']]) {
    const shown = once(win, 'show', { signal: AbortSignal.timeout(4000) })
    page.send('popup:add', { id, sender, tag: sender, body: 'Test ' + id, receivedAt: Date.now() })
    try {
      await shown
    } catch (err) {
      const state = await page.executeJavaScript('[document.visibilityState, document.querySelector(".body")?.textContent]')
      throw new Error('Popup ' + id + ' failed to show: ' + JSON.stringify(state), { cause: err })
    }
    assert.equal(await page.executeJavaScript('document.querySelector(".sender").textContent'), sender)
    const hidden = once(win, 'hide', { signal: AbortSignal.timeout(5000) })
    if (id === 3) {
      await hidden
      console.log('Popup 3 shown and expired after previous reply under pointer')
      break
    }
    await page.executeJavaScript(`
      document.dispatchEvent(new MouseEvent('mouseenter'))
      document.querySelector('.input').value = 'Test reply'
      document.querySelector('.send').click()
    `)
    await hidden
    assert.deepEqual(replies.at(-1), { id, sender, text: 'Test reply' })
    console.log('Popup ' + id + ' shown, replied, and hidden')
  }

  const shown = once(win, 'show', { signal: AbortSignal.timeout(4000) })
  page.send('popup:add', { id: 4, sender: 'Pat', body: 'Hover test', receivedAt: Date.now() })
  await shown
  await page.executeJavaScript(`document.querySelector('.card').dispatchEvent(new MouseEvent('mouseenter'))`)
  page.send('popup:remove', 4)
  await new Promise((resolve) => setTimeout(resolve, 2500))
  assert.equal(win.isVisible(), true, 'hovered card should remain visible past its timer and notification close')
  assert.equal(await page.executeJavaScript('document.querySelector(".body")?.textContent'), 'Hover test')
  const hidden = once(win, 'hide', { signal: AbortSignal.timeout(4000) })
  await page.executeJavaScript(`document.querySelector('.card').dispatchEvent(new MouseEvent('mouseleave'))`)
  await hidden
  console.log('Popup 4 stayed open while hovered and expired after pointer left')
}

app.whenReady().then(test).then(() => app.exit(0), (err) => {
  console.error(err)
  app.exit(1)
})
