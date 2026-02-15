// 1. Data Source
const defaultCommands = [
  { title: "current time", content: new Date().toLocaleTimeString() },
];
const STORAGE_KEY = "my_slash_commands";
// 2. Styles
const style = document.createElement("style");
style.textContent = `
  .slash-dropdown {
    position: absolute;
    background: #1e1e1e;
    color: #e0e0e0;
    border: 1px solid #333;
    border-radius: 6px;
    font-family: sans-serif;
    font-size: 14px;
    z-index: 10000;
    min-width: 200px;
    max-height: 300px;
    overflow-y: auto;
    box-shadow: 0 4px 12px rgba(0,0,0,0.3);
    display: none;
  }
  .slash-item {
    padding: 8px 12px;
    cursor: pointer;
    transition: background 0.1s;
  }
  .slash-item:hover, .slash-item.active {
    background: #007acc;
    color: #fff;
  }
  /* Example styles for the content editable div */
  .editable-box {
    border: 1px solid #ccc;
    padding: 10px;
    min-height: 50px;
    margin-top: 10px;
    border-radius: 4px;
  }
`;
document.head.appendChild(style);

// 3. Controller Class
class SlashCommandController {
  constructor() {
    this.data = [];
    this.dropdown = null;
    this.suggestions = [];
    this.selectedIndex = 0;
    this.observer = null;
    // Tracks context of where the command was triggered
    this.activeContext = {
      target: null,
      type: null, // 'input' or 'contenteditable'
      range: null, // for contenteditable
      textNode: null, // for contenteditable
    };

    this.init();
  }
  // --- Data Logic ---

  loadCommands() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      // If found, parse JSON; if not, return defaults
      return saved ? JSON.parse(saved) : defaultCommands;
    } catch (e) {
      console.error("Failed to load commands from LocalStorage", e);
      return defaultCommands;
    }
  }
  async init() {
    this.data = await this.loadFromSharedStorage();
    this.createDropdown();
    this.setupMutationObserver();
    this.listenForChanges();

    // 1. Store function references so we can remove them later
    this.onInput = (e) => this.handleInput(e);
    this.onKeydown = (e) => this.handleKeydown(e);
    this.onClick = (e) => this.handleClickOutside(e);

    // 2. Use those references to add listeners

    document.addEventListener("input", this.onInput);
    document.addEventListener("keydown", this.onKeydown);
    document.addEventListener("click", this.onClick);
  }
  async loadFromSharedStorage() {
    return new Promise((resolve) => {
      chrome.storage.local.get(["my_slash_commands"], (result) => {
        resolve(result.my_slash_commands || []);
      });
    });
  }
  listenForChanges() {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === "local" && changes.my_slash_commands) {
        this.data = changes.my_slash_commands.newValue;
        console.log("Data synced from Popup!");
      }
    });
  }
  destroy() {
    // Stop the observer
    if (this.observer) this.observer.disconnect();

    // Remove the UI element
    if (this.dropdown) this.dropdown.remove();

    // 3. IMPORTANT: Actually remove the global listeners
    document.removeEventListener("input", this.onInput);
    document.removeEventListener("keydown", this.onKeydown);
    document.removeEventListener("click", this.onClick);

    console.log("SlashCommandController destroyed and memory cleared.");
  }
  setupMutationObserver() {
    // We observe the body for any children being added/removed
    this.observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === "childList") {
          // If the dropdown was deleted by the SPA router, recreate it
          if (!document.body.contains(this.dropdown)) {
            this.createDropdown();
          }
        }
      }
    });

    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }
  createDropdown() {
    this.dropdown = document.createElement("div");
    this.dropdown.className = "slash-dropdown";
    document.body.appendChild(this.dropdown);
  }
  // --- Core Logic: Parsing Input ---

  handleInput(e) {
    const target = e.target;
    let textBeforeCursor = "";

    // Case 1: Input or Textarea
    if (target.matches('input, textarea, [contenteditable="true"]')) {
      const cursor = target.selectionStart;
      textBeforeCursor = target.value.slice(0, cursor);
      this.activeContext = { target, type: "input" };
    }
    // Case 2: ContentEditable (div, span, etc.)
    else if (target.isContentEditable) {
      const selection = window.getSelection();
      if (selection.rangeCount === 0) return;

      const range = selection.getRangeAt(0);
      const node = range.startContainer;

      // We only support triggering commands inside text nodes for simplicity
      if (node.nodeType === Node.TEXT_NODE) {
        textBeforeCursor = node.textContent.slice(0, range.startOffset);
        this.activeContext = {
          target,
          type: "contenteditable",
          range: range,
          textNode: node,
        };
      } else {
        this.hideDropdown();
        return;
      }
    } else {
      return;
    }

    // Check for Slash Command match
    const match = textBeforeCursor.match(/\/(\w*)$/); // Match /word at end

    if (!match) {
      this.hideDropdown();
      return;
    }

    const query = match[1].toLowerCase();
    this.suggestions = this.data.filter((item) =>
      item.title.toLowerCase().includes(query),
    );

    if (this.suggestions.length === 0) {
      this.hideDropdown();
      return;
    }

    this.showDropdown();
  }

  // --- UI: Displaying Dropdown ---

  showDropdown() {
    this.dropdown.innerHTML = "";
    this.selectedIndex = 0;

    this.suggestions.forEach((item, index) => {
      const option = document.createElement("div");
      option.className = `slash-item ${index === 0 ? "active" : ""}`;
      option.textContent = item.title;
      option.onclick = () => this.insertCommand(item);
      this.dropdown.appendChild(option);
    });

    this.positionDropdown();
    this.dropdown.style.display = "block";
  }

  positionDropdown() {
    const { target, type } = this.activeContext;
    const scrollTop = window.scrollY || document.documentElement.scrollTop;
    const scrollLeft = window.scrollX || document.documentElement.scrollLeft;

    let top, left;

    if (type === "contenteditable") {
      // Get exact position of the caret!
      const rect = window.getSelection().getRangeAt(0).getBoundingClientRect();
      // Guard against empty range rects (happens sometimes on new lines)
      if (rect.width === 0 && rect.height === 0) {
        const elRect = target.getBoundingClientRect();
        top = elRect.bottom;
        left = elRect.left;
      } else {
        top = rect.bottom;
        left = rect.left;
      }
    } else {
      // Standard input positioning
      const rect = target.getBoundingClientRect();
      top = rect.bottom;
      left = rect.left;
    }

    this.dropdown.style.top = `${top + scrollTop + 4}px`;
    this.dropdown.style.left = `${left + scrollLeft}px`;
  }

  // --- Action: Inserting Text ---

  insertCommand(item) {
    const { target, type, textNode } = this.activeContext;
    if (!target) return;

    if (type === "input") {
      // 1. Handle Input/Textarea
      const value = target.value;
      const cursor = target.selectionStart;
      const before = value.slice(0, cursor);
      const match = before.match(/\/(\w*)$/);

      if (match) {
        const startIdx = cursor - match[0].length;
        const newValue =
          value.slice(0, startIdx) + item.content + value.slice(cursor);
        target.value = newValue;

        const newCursor = startIdx + item.content.length;
        target.setSelectionRange(newCursor, newCursor);
        target.focus();
      }
    } else if (type === "contenteditable") {
      // 2. Handle ContentEditable
      const text = textNode.textContent;
      const selection = window.getSelection();
      const range = selection.getRangeAt(0);
      const cursor = range.startOffset;

      const before = text.slice(0, cursor);
      const match = before.match(/\/(\w*)$/);

      if (match) {
        const matchStr = match[0];
        const startIdx = cursor - matchStr.length;

        // Construct new text for the node
        const newTextContent =
          text.slice(0, startIdx) + item.content + text.slice(cursor);

        // Update the DOM node
        textNode.textContent = newTextContent;

        // Restore Caret Position
        const newCursor = startIdx + item.content.length;
        const newRange = document.createRange();
        newRange.setStart(textNode, newCursor);
        newRange.setCollapse(true);
        selection.removeAllRanges();
        selection.addRange(newRange);
      }
    }

    this.hideDropdown();
  }

  // --- Utilities ---

  hideDropdown() {
    if (this.dropdown) this.dropdown.style.display = "none";
    this.activeContext = {
      target: null,
      type: null,
      range: null,
      textNode: null,
    };
  }

  handleClickOutside(e) {
    if (
      this.dropdown.style.display === "block" &&
      !this.dropdown.contains(e.target)
    ) {
      this.hideDropdown();
    }
  }

  handleKeydown(e) {
    if (this.dropdown.style.display !== "block") return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      this.selectedIndex = (this.selectedIndex + 1) % this.suggestions.length;
      this.updateHighlight();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      this.selectedIndex =
        (this.selectedIndex - 1 + this.suggestions.length) %
        this.suggestions.length;
      this.updateHighlight();
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      this.insertCommand(this.suggestions[this.selectedIndex]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      this.hideDropdown();
    }
  }

  updateHighlight() {
    const items = this.dropdown.querySelectorAll(".slash-item");
    items.forEach((item, idx) => {
      item.classList.toggle("active", idx === this.selectedIndex);
      if (idx === this.selectedIndex) item.scrollIntoView({ block: "nearest" });
    });
  }
}

// 4. Initialize
new SlashCommandController();
