const { app, BrowserWindow, ipcMain, dialog } = require('electron');//
const path = require('path');// Built-in module
const fs = require('fs');// Built-in module
const fetch = require('node-fetch');// Pastikan node-fetch sudah terinstal
const versionInfo = require('win-version-info');// Pastikan win-version-info sudah terinstal
const RAWG_API_KEY = '30c96bc8641a4d5fa6f5ebcce616c41c'; // ← Ganti dengan API key kamu
const savePath = path.join(app.getPath('userData'), 'game-list.json'); // Path untuk menyimpan daftar game
const GOOGLE_API_KEY = 'AIzaSyBMY9dJNsTBMVVIe-u7AOoGeMCQCfHcdU0'; // Your Google API Key
const GOOGLE_CX = '026048a08eae044d1'; // Custom Search Engine ID

function createWindow() {
    const win = new BrowserWindow({
        width: 800,
        height: 600,
        transparent: true,
        frame: false,
        backgroundColor: '#00000010',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false,
            webviewTag: true
        }
    });

    win.loadFile('index.html');
}

app.whenReady().then(createWindow);



// Daftar kata blacklist untuk menyaring file yang tidak diinginkan
const blacklist = [
    'setup', 'uninstall', 'crash', 'touchup', 'cleanup', 'vc_redist', 'eac', 'easyanticheat',
    'installer', 'microsoft', 'directx', 'redistributable', 'readme', 'patch', 'update',
    'launcher', 'config', 'configurator', 'helper', 'support', 'repair', 'diagnostic',
    'dxwebsetup', 'dotnet', 'nvidia', 'amd', 'intel', 'motionhand', 'win', 'c++'
];


// Save game list to file
function saveGameListToFile(gameList) {
    try {
        fs.writeFileSync(savePath, JSON.stringify(gameList, null, 2));
    } catch (err) {
        console.error('Gagal menyimpan otomatis:', err);
    }
}


// Load game list from file
ipcMain.handle('load-game-list', async () => {
    try {
        if (fs.existsSync(savePath)) {
            const data = fs.readFileSync(savePath, 'utf-8');
            return JSON.parse(data);
        }
        return [];
    } catch (err) {
        console.error('Gagal memuat daftar game:', err);
        return [];
    }
});


// overwrite the entire game list
ipcMain.handle('overwrite-game-list', async (event, updatedList) => {
    try {
        saveGameListToFile(updatedList);
        return { success: true };
    } catch (err) {
        console.error('Gagal overwrite daftar game:', err);
        return { success: false, error: err.message };
    }
});


// add a new game entry
ipcMain.handle('add-game-entry', async (event, newEntry) => {
    try {
        let currentList = [];
        if (fs.existsSync(savePath)) {
            currentList = JSON.parse(fs.readFileSync(savePath, 'utf-8'));
        }
        currentList.push(newEntry);
        saveGameListToFile(currentList);
        return { success: true };
    } catch (err) {
        console.error('Gagal menambahkan game:', err);
        return { success: false, error: err.message };
    }
});


// select and scan folder for .exe files
ipcMain.handle('select-and-scan-folder', async () => {
    const result = await dialog.showOpenDialog({
        properties: ['openDirectory']
    });

    if (result.canceled || result.filePaths.length === 0) return [];

    const folderPath = result.filePaths[0];
    const gameFiles = [];
    const seenNames = new Set();

    function scanDir(dir) {
        const items = fs.readdirSync(dir, { withFileTypes: true });
        for (const item of items) {
            const fullPath = path.join(dir, item.name);
            if (item.isDirectory()) {
                scanDir(fullPath);
            } else if (item.isFile() && path.extname(item.name).toLowerCase() === '.exe') {
                const stats = fs.statSync(fullPath);
                const lowerName = item.name.toLowerCase();
                const metadata = getExeMetadata(fullPath);
                const combinedMeta = `${metadata.productName} ${metadata.fileDescription}`.toLowerCase();

                if (
                    stats.size > 5 * 1024 * 1024 &&
                    !blacklist.some(k => lowerName.includes(k)) &&
                    !blacklist.some(k => combinedMeta.includes(k)) &&
                    !seenNames.has(lowerName)
                ) {
                    seenNames.add(lowerName);
                    gameFiles.push({ path: fullPath, metadata });
                }
            }
        }
    }

    try {
        scanDir(folderPath);

        const fileDetails = await Promise.all(gameFiles.map(async ({ path: filePath, metadata }) => {
            const icon = await getIconFromExecutable(filePath);
            const cover = await getGameCoverFromRAWG(metadata.displayName);

            return {
                path: filePath,
                name: metadata.displayName,
                extension: '.exe',
                icon: icon,
                cover: cover
            };
        }));

        return fileDetails;
    } catch (err) {
        console.error('Gagal scan folder:', err);
        return [];
    }
});


// select a single .exe file
ipcMain.handle('select-single-file', async () => {
    const result = await dialog.showOpenDialog({
        properties: ['openFile']
    });

    if (result.canceled || result.filePaths.length === 0) return null;

    const filePath = result.filePaths[0];
    const metadata = getExeMetadata(filePath);
    const icon = await getIconFromExecutable(filePath);
    const cover = await getGameCoverFromRAWG(metadata.displayName);

    return {
        path: filePath,
        name: metadata.displayName,
        extension: path.extname(filePath),
        icon: icon,
        cover: cover
    };
});


// launch the executable
ipcMain.handle('launch-executable', async (event, exePath) => {
  require('child_process').execFile(exePath);
});

// select an image file for custom cover
ipcMain.handle('select-image-file', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [
      { name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp'] },
      { name: 'All Files', extensions: ['*'] }
    ]
  });

  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

// search Google Images for a query
ipcMain.handle('search-google-images', async (event, { query, orientation }) => {
  try {
    const url = `https://www.googleapis.com/customsearch/v1?q=${encodeURIComponent(query)}&searchType=image&key=${GOOGLE_API_KEY}&cx=${GOOGLE_CX}&num=10`;
    const response = await fetch(url);
    const data = await response.json();

    const filtered = (data.items || []).filter(img => {
      const w = img.image?.width || 0;
      const h = img.image?.height || 0;

      if (orientation === 'landscape') return w > h;
      if (orientation === 'portrait') return h > w;
      return true; // 'any'
    });

    return filtered;
  } catch (err) {
    console.error('Gagal ambil gambar dari Google:', err);
    return [];
  }
});

ipcMain.handle('open-edit-window', async (event, gameData, index) => {
  const editWin = new BrowserWindow({
    width: 600,
    height: 700,
    parent: BrowserWindow.getFocusedWindow(),
    modal: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'editPreload.js'),
      contextIsolation: true
    }
  });

  editWin.loadFile('edit.html');
  editWin.once('ready-to-show', () => {
    editWin.webContents.send('load-game-data', gameData, index);
    editWin.show();
  });
});



// Ambil metadata dari file .exe
function getExeMetadata(filePath) {
    try {
        const info = versionInfo(filePath);
        return {
            productName: info.ProductName || '',
            fileDescription: info.FileDescription || '',
            displayName: info.ProductName || info.FileDescription || path.basename(filePath)
        };
    } catch (err) {
        const fallback = path.basename(path.dirname(filePath));
        return {
            productName: '',
            fileDescription: '',
            displayName: fallback || path.basename(filePath)
        };
    }
}


// Ambil icon dari file .exe
async function getIconFromExecutable(filePath) {
    try {
        const icon = await app.getFileIcon(filePath, { size: 'large' });
        return icon.toDataURL();
    } catch (err) {
        console.error('Gagal ambil icon:', err);
        return null;
    }
}



// Ambil cover game dari API RAWG
async function getGameCoverFromRAWG(gameName) {
    try {
        const normalized = normalizeGameName(gameName);
        const searchUrl = `https://api.rawg.io/api/games?search=${encodeURIComponent(normalized)}&key=${RAWG_API_KEY}`;
        const searchResponse = await fetch(searchUrl);
        const searchData = await searchResponse.json();

        if (!searchData.results || searchData.results.length === 0) {
            console.warn('Game tidak ditemukan:', normalized);
            return 'assets/default-cover.jpg';
        }

        const slug = searchData.results[0].slug;
        console.log('Slug ditemukan:', slug);

        const detailUrl = `https://api.rawg.io/api/games/${slug}?key=${RAWG_API_KEY}`;
        const detailResponse = await fetch(detailUrl);
        const detailData = await detailResponse.json();

        console.log('Detail game:', detailData);

        const cover = detailData.background_image;
        console.log('Cover URL:', cover);

        return cover || 'assets/default-cover.jpg';
    } catch (err) {
        console.error('Gagal ambil cover dari RAWG:', err);
        return 'assets/default-cover.jpg';
    }
}


// Normalisasi nama game untuk pencarian
function normalizeGameName(name) {
    return name
        .replace(/™|®|©/gi, '')
        .replace(/[^a-zA-Z0-9\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}


