const STORAGE_KEY = "my_slash_commands";

// Select DOM elements
const titleInput = document.getElementById("cmd-title");
const contentInput = document.getElementById("cmd-content");
const addBtn = document.getElementById("add-btn");
const listContainer = document.getElementById("command-list");

// Initialize the list on load
document.addEventListener("DOMContentLoaded", renderList);

// Add Command Logic
addBtn.addEventListener("click", () => {
  const title = titleInput.value.trim().toLowerCase();
  const content = contentInput.value.trim();

  if (!title || !content) {
    alert("Please fill in both fields!");
    return;
  }

  getStoredCommands().then((commands) => {
    // Prevent duplicate titles
    if (commands.find((c) => c.title === title)) {
      alert("This command title already exists!");
      return;
    }

    commands.push({ title, content });
    saveCommands(commands);

    // Clear inputs and refresh UI
    titleInput.value = "";
    contentInput.value = "";
    renderList();
  });
});

// Load from Storage
function getStoredCommands() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEY], (result) => {
      resolve(result[STORAGE_KEY] || []);
    });
  });
}

// Save to Storage
function saveCommands(commands) {
  chrome.storage.local.set({ [STORAGE_KEY]: commands }, () => {
    console.log("Commands saved to shared storage");
  });
}

// Render the UI List
function renderList() {
  getStoredCommands().then((commands) => {
    listContainer.innerHTML = "";

    if (commands.length === 0) {
      listContainer.innerHTML =
        '<div style="color:#666; text-align:center;">No commands yet.</div>';
      return;
    }

    commands.forEach((cmd, index) => {
      const item = document.createElement("div");
      item.className = "command-item";
      item.innerHTML = `
        <span><strong>/${cmd.title}</strong></span>
        <span class="delete-btn" data-index="${index}">remove</span>
      `;
      listContainer.appendChild(item);
    });

    // Attach delete listeners
    document.querySelectorAll(".delete-btn").forEach((btn) => {
      btn.onclick = (e) => {
        const idx = e.target.getAttribute("data-index");
        deleteCommand(idx);
      };
    });
  });
}

// Delete Logic
function deleteCommand(index) {
  getStoredCommands().then((commands) => {
    commands.splice(index, 1);
    saveCommands(commands);
    renderList();
  });
}
