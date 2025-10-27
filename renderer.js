const filePickerBtn = document.getElementById('filePicker');
const manualPickerBtn = document.getElementById('manualPicker');
const container = document.querySelector('.containerGameList');

let gameList = [];


// Render game list
function renderGameList(games) {
  container.innerHTML = '';

  games.forEach((game, index) => {
    const card = document.createElement('div');
    card.className = 'relative bg-gray-900 rounded overflow-hidden shadow w-full max-w-md';


    card.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showContextMenu(game, index, e.pageX, e.pageY);
    });

    const cover = document.createElement('img');
    cover.src = game.cover || 'assets/default-cover.jpg';
    cover.alt = 'Game Cover';
    cover.className = 'w-full h-full object-cover';

    const overlay = document.createElement('div');
    overlay.className = 'absolute bottom-0 left-0 right-0 bg-black bg-opacity-60 p-2 text-white';

    overlay.innerHTML = `
      <h2 class="text-lg font-semibold">${game.name}</h2>
    `;

    const deleteBtn = document.createElement('button');
    deleteBtn.textContent = '✖';
    deleteBtn.className = 'absolute top-2 right-2 text-red-400 hover:text-red-600 text-xl z-10';
    deleteBtn.onclick = async () => {
      gameList.splice(index, 1);
      renderGameList(gameList);
      await window.electronAPI.overwriteGameList(gameList);
    };

    card.appendChild(cover);
    card.appendChild(overlay);
    card.appendChild(deleteBtn);
    container.appendChild(card);
  });
}

// Load saved games on startup
window.addEventListener('DOMContentLoaded', async () => {
  const savedGames = await window.electronAPI.loadGameList();
  if (savedGames.length > 0) {
    gameList = savedGames;
    renderGameList(gameList);
  }
});

// Event listeners for buttons File Picker and Manual Picker
filePickerBtn.addEventListener('click', async () => {
  const games = await window.electronAPI.selectAndScanFolder();
  for (const game of games) {
    gameList.push(game);
    await window.electronAPI.addGameEntry(game);
  }
  renderGameList(gameList);
});

manualPickerBtn.addEventListener('click', async () => {
  const game = await window.electronAPI.selectSingleFile();
  if (game) {
    gameList.push(game);
    renderGameList(gameList);
    await window.electronAPI.addGameEntry(game);
  }
});

// Function to launch the game executable
function launchGame(path) {
  window.electronAPI.launchExecutable(path);
}

// fungsi untuk delete game
function deleteGame(index) {
  gameList.splice(index, 1);
  renderGameList(gameList);
  window.electronAPI.overwriteGameList(gameList);
}

// fungsi untuk show context menu
function showContextMenu(game, index, x, y) {
  const existingMenu = document.getElementById('contextMenu');
  if (existingMenu) existingMenu.remove();

  const menu = document.createElement('div');
  menu.id = 'contextMenu';
  menu.className = 'absolute bg-gray-800 text-white rounded shadow-lg z-50';
  menu.style.top = `${y}px`;
  menu.style.left = `${x}px`;
  menu.innerHTML = `
    <button class="block px-4 py-2 hover:bg-gray-700 w-full text-left" onclick="launchGame('${game.path}')">🎮 Jalankan Game</button>
    <button class="block px-4 py-2 hover:bg-gray-700 w-full text-left" onclick="editGame(${index})">✏️ Edit</button>
    <button class="block px-4 py-2 hover:bg-gray-700 w-full text-left" onclick="deleteGame(${index})">🗑️ Hapus</button>
  `;

  document.body.appendChild(menu);

  // Hapus menu saat klik di luar
  document.addEventListener('click', () => {
    const m = document.getElementById('contextMenu');
    if (m) m.remove();
  }, { once: true });
}

// fungsi untuk edit game (placeholder)
function editGame(index) {
  const game = gameList[index];
  window.electronAPI.openEditWindow(game, index);
  const form = document.createElement('div');
  form.className = 'fixed top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 bg-gray-900 p-6 rounded shadow-lg z-50 text-white w-full max-w-md';
  form.innerHTML = `
    <h2 class="text-xl mb-4">Edit Game</h2>
    <label>Nama:</label>
    <input type="text" value="${game.name}" id="editName" class="w-full mb-2 bg-gray-700 p-2 rounded">
    <label>Path:</label>
    <input type="text" value="${game.path}" id="editPath" class="w-full mb-2 bg-gray-700 p-2 rounded">
    <label>Cover URL:</label>
    <div class="flex gap-2 items-center mb-4">
      <input type="text" value="${game.cover}" id="editCover" class="flex-1 bg-gray-700 p-2 rounded">
      <button onclick="searchGoogleImages(${index})" class="bg-gray-600 px-3 py-2 rounded text-white">...</button>
    </div>
    <label class="block mb-1">Cari Cover dari Google:</label>
    <div class="flex gap-2 mb-2">
      <input type="text" id="googleSearchQuery" value="${game.name}" class="flex-1 bg-gray-700 p-2 rounded text-white" placeholder="Nama game...">
      <select id="imageOrientation" class="bg-gray-700 p-2 rounded text-white">
        <option value="landscape">Landscape</option>
        <option value="portrait">Portrait</option>
        <option value="any">Semua</option>
      </select>
      <button onclick="searchGoogleImages(${index})" class="bg-blue-600 px-4 py-2 rounded text-white">Cari</button>
    </div>
    <div id="googleImageResults" class="grid grid-cols-2 gap-2 max-h-[300px] overflow-y-auto mb-4"></div>
    <div class="flex justify-end gap-2">
      <button onclick="saveEdit(${index})" class="bg-green-600 px-4 py-2 rounded">Simpan</button>
      <button onclick="document.body.removeChild(this.closest('.fixed'))" class="bg-red-600 px-4 py-2 rounded">Batal</button>
    </div>
  `;

  document.body.appendChild(form);
}


// fungsi untuk open cover picker
function openCoverPicker(index) {
  window.electronAPI.selectImageFile().then(filePath => {
    if (filePath) {
      document.getElementById('editCover').value = filePath;
    }
  });
}

// fungsi untuk open google image picker
function openGoogleImagePicker(gameName, index) {
  const query = encodeURIComponent(gameName + ' game cover');
  const searchUrl = `https://www.google.com/search?tbm=isch&q=${query}`;

  const picker = document.createElement('div');
  picker.className = 'fixed top-0 left-0 w-full h-full bg-black bg-opacity-80 z-50 flex justify-center items-center';
  picker.innerHTML = `
    <div class="bg-gray-900 p-4 rounded w-[90%] h-[90%] relative overflow-hidden">
      <h2 class="text-white text-lg mb-2">Cari Gambar dari Google</h2>
      <div class="flex gap-2 mb-4">
        <input type="text" id="googleSearchQuery" value="${gameName}" class="flex-1 bg-gray-700 p-2 rounded text-white" placeholder="Nama game...">
        <button onclick="updateGoogleImageResults()" class="bg-blue-600 px-4 py-2 rounded text-white">Cari</button>
      </div>
      <div id="googleImageResults" class="h-[80%] overflow-y-auto border border-gray-700 rounded">
        <iframe id="googleImageFrame" src="${searchUrl}" class="w-full h-full rounded"></iframe>
      </div>
      <button onclick="document.body.removeChild(this.closest('.fixed'))" class="absolute top-2 right-2 bg-red-600 px-3 py-1 rounded text-white">✖</button>
      <p class="text-sm text-gray-300 mt-2">Klik kanan gambar → Salin alamat gambar → Tempel ke input cover.</p>
    </div>
  `;
  document.body.appendChild(picker);
}
function updateGoogleImageResults() {
  const query = document.getElementById('googleSearchQuery').value.trim();
  if (!query) return;

  const encodedQuery = encodeURIComponent(query + ' game cover');
  const url = `https://www.google.com/search?tbm=isch&q=${encodedQuery}`;
  document.getElementById('googleImageFrame').src = url;
}

// fungsi untuk search google images
function searchGoogleImages(index) {
  const query = document.getElementById('googleSearchQuery').value.trim();
  const orientation = document.getElementById('imageOrientation')?.value || 'landscape';

  if (!query) return;

  const container = document.getElementById('googleImageResults');
  container.innerHTML = '<p class="text-gray-400">Mencari gambar...</p>';

  window.electronAPI.searchGoogleImages({ query, orientation }).then(images => {
    container.innerHTML = '';
    images.forEach(img => {
      const thumbWrapper = document.createElement('div');
      thumbWrapper.className = 'flex flex-col items-center gap-1';

      const thumb = document.createElement('img');
      thumb.src = img.link;
      thumb.className = 'w-full h-32 object-cover rounded cursor-pointer hover:opacity-80';
      thumb.onclick = () => {
        document.getElementById('editCover').value = img.link;
      };

      const resText = document.createElement('span');
      resText.className = 'text-xs text-gray-400';
      resText.textContent = `${img.image?.width}×${img.image?.height}`;

      thumbWrapper.appendChild(thumb);
      thumbWrapper.appendChild(resText);
      container.appendChild(thumbWrapper);
    });
  });
}


// 
function openGoogleImageWebview(gameName) {
  const template = document.getElementById('webviewTemplate');
  const popup = template.content.cloneNode(true);

  // Ambil elemen dari dalam popup, bukan dari document
  const webview = popup.querySelector('#googleImageWebview');
  const input = popup.querySelector('#webviewSearchQuery');
  const searchBtn = popup.querySelector('#webviewSearchBtn');
  const closeBtn = popup.querySelector('#webviewCloseBtn');

  input.value = gameName;
  webview.src = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(gameName + ' game cover')}`;

  searchBtn.onclick = () => {
    const query = input.value.trim();
    if (query) {
      webview.src = `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(query + ' game cover')}`;
    }
  };

  closeBtn.onclick = () => {
    document.body.removeChild(closeBtn.closest('.fixed'));
  };

  // Setelah semua siap, baru tambahkan ke body
  document.body.appendChild(popup);
}



// fungsi untuk save edit game
function saveEdit(index) {
  const updated = {
    ...gameList[index],
    name: document.getElementById('editName').value,
    path: document.getElementById('editPath').value,
    cover: document.getElementById('editCover').value
  };
  gameList[index] = updated;
  renderGameList(gameList);
  window.electronAPI.overwriteGameList(gameList);
  document.querySelector('.fixed').remove();
}
// Tutup context menu jika klik di luar
