// DOM Elements
const dropArea = document.getElementById('drop-area');
const previewArea = document.getElementById('file-preview');
const searchInput = document.getElementById('search-input');
const searchButton = document.getElementById('search-btn');
const containerArea = document.getElementById('container-area');
const addTagsButton = document.getElementById('add-tags-btn');

// Variabel untuk menyimpan file dan container
let containers = JSON.parse(localStorage.getItem('containers')) || [];
let files = JSON.parse(localStorage.getItem('files')) || [];

// Fungsi untuk membuat container baru
window.onload = function() {
  document.getElementById('create-container-btn').addEventListener('click', function() {
    const containerName = document.getElementById('container-name').value;
    const description = document.getElementById('container-description').value;

    if (containerName && description) {
      createContainer(containerName, description);
    } else {
      alert('Nama dan deskripsi container harus diisi!');
    }
  });

  function createContainer(name, description) {
    const container = {
      id: Date.now(),
      name: name,
      description: description,
      files: [],
      image: 'https://via.placeholder.com/200'  // Placeholder image
    };
    containers.push(container);
    localStorage.setItem('containers', JSON.stringify(containers));
    alert(`Container "${name}" berhasil dibuat!`);
    displayContainers();  // Tampilkan container yang baru dibuat
  }

  function displayContainers() {
    containerArea.innerHTML = ''; // Clear container area
    containers.forEach(container => {
      const containerDiv = document.createElement('div');
      containerDiv.classList.add('container-item');
      containerDiv.innerHTML = `
        <img src="${container.image}" alt="${container.name}" />
        <p>${container.name}</p>
      `;
      containerArea.appendChild(containerDiv);
    });
  }

  displayContainers(); // Menampilkan container yang ada saat aplikasi dimuat
};
