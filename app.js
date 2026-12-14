(() => {
  'use strict';

  const PDF_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

  const state = {
    pdfText: '',
    pdfFileName: '',
    pdfPages: 0,
    currentMode: 'summary',
    lastRawText: '',
    isBusy: false
  };

  const dom = {
    pdfInput: document.getElementById('pdfInput'),
    uploadBox: document.getElementById('uploadBox'),
    uploadSection: document.getElementById('uploadSection'),
    editorSection: document.getElementById('editorSection'),
    pdfStatusText: document.getElementById('pdfStatusText'),
    pdfFileDetails: document.getElementById('pdfFileDetails'),
    courseInput: document.getElementById('courseInput'),
    wordCount: document.getElementById('wordCount'),
    pdfPagesCount: document.getElementById('pdfPagesCount'),
    activeModeLabel: document.getElementById('activeModeLabel'),
    resultSubtitle: document.getElementById('resultSubtitle'),
    result: document.getElementById('result'),
    copyBtn: document.getElementById('copyBtn'),
    clearAllBtn: document.getElementById('clearAllBtn'),
    sidebarMenu: document.getElementById('sidebarMenu')
  };

  const MODE_LABELS = {
    summary: 'Résumé',
    keywords: 'Mots-clés',
    quiz: 'Quiz (10 Qs)',
    flashcards: 'Flashcards'
  };

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatInline(text) {
    let html = escapeHtml(text);
    html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    return html;
  }

  function countWords(text) {
    const trimmed = String(text ?? '').trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).filter(Boolean).length;
  }

  function getSourceContent() {
    const typed = dom.courseInput ? dom.courseInput.value.trim() : '';
    const pdf = state.pdfText ? state.pdfText.trim() : '';

    if (pdf && typed) {
      return `${pdf}\n\n${typed}`;
    }
    if (pdf) {
      return pdf;
    }
    return typed;
  }

  function updateStats() {
    const content = getSourceContent();
    if (dom.wordCount) {
      dom.wordCount.textContent = String(countWords(content));
    }
    if (dom.pdfPagesCount) {
      dom.pdfPagesCount.textContent = String(state.pdfPages);
    }
    if (dom.activeModeLabel) {
      dom.activeModeLabel.textContent = MODE_LABELS[state.currentMode] || 'Résumé';
    }
  }

  function setActiveTabs(mode) {
    state.currentMode = mode;
    updateStats();

    document.querySelectorAll('.ai-tab').forEach((tab) => {
      tab.classList.toggle('active', tab.getAttribute('data-mode') === mode);
    });
  }

  function showLoader(message) {
    if (!dom.result) return;
    dom.result.classList.remove('result-animate');
    void dom.result.offsetWidth;
    dom.result.classList.add('result-animate');
    dom.result.innerHTML = `
      <div class="loader-box">
        <div class="spinner"></div>
        <p>${escapeHtml(message)}</p>
      </div>
    `;
  }

  function showWarning(message) {
    if (!dom.result) return;
    dom.result.classList.remove('result-animate');
    void dom.result.offsetWidth;
    dom.result.classList.add('result-animate');
    dom.result.innerHTML = `
      <div class="alert-warning">
        <i class="fa-solid fa-triangle-exclamation"></i>
        <span>${escapeHtml(message)}</span>
      </div>
    `;
  }

  async function extractPdfContent(file) {
    const pdfjsLib = window.pdfjsLib || window['pdfjs-dist/build/pdf'];
    if (!pdfjsLib || typeof pdfjsLib.getDocument !== 'function') {
      throw new Error('La bibliothèque PDF.js n’est pas chargée.');
    }

    if (pdfjsLib.GlobalWorkerOptions && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER_URL;
    }

    const buffer = await file.arrayBuffer();
    const doc = await pdfjsLib.getDocument({ data: buffer }).promise;
    state.pdfPages = doc.numPages || 0;

    const pages = [];
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum);
      const textObj = await page.getTextContent();
      const pageText = textObj.items
        .map((item) => (typeof item.str === 'string' ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();

      if (pageText) {
        pages.push(pageText);
      }
    }

    return pages.join('\n\n').trim();
  }

  async function handlePdfFile(file) {
    if (!file) return;

    state.pdfFileName = file.name;
    if (dom.pdfStatusText) {
      dom.pdfStatusText.innerHTML = `<strong>${escapeHtml(file.name)}</strong>`;
    }
    if (dom.pdfFileDetails) {
      dom.pdfFileDetails.textContent = 'Extraction du texte en cours...';
    }

    showLoader(`Lecture du PDF "${file.name}"...`);

    try {
      const extracted = await extractPdfContent(file);
      state.pdfText = extracted;

      if (!extracted) {
        state.pdfPages = 0;
        updateStats();
        if (dom.pdfFileDetails) {
          dom.pdfFileDetails.textContent = 'Aucun texte détecté dans ce PDF';
        }
        showWarning('Ce fichier PDF ne contient pas de texte extractible.');
        return;
      }

      if (dom.pdfFileDetails) {
        dom.pdfFileDetails.textContent = `${state.pdfPages} page(s) • ${countWords(extracted)} mots extraits`;
      }

      updateStats();

      if (dom.result) {
        dom.result.innerHTML = `
          <div class="empty-state">
            <div class="empty-icon">
              <i class="fa-solid fa-file-circle-check"></i>
            </div>
            <h3>PDF importé</h3>
            <p><strong>${escapeHtml(file.name)}</strong> est prêt. Cliquez sur <strong>Résumer</strong>, <strong>Mots-clés</strong>, <strong>Quiz (10 questions)</strong> ou <strong>Flashcards</strong>.</p>
          </div>
        `;
      }
    } catch (err) {
      state.pdfText = '';
      state.pdfPages = 0;
      updateStats();
      if (dom.pdfFileDetails) {
        dom.pdfFileDetails.textContent = 'Erreur de lecture du PDF';
      }
      showWarning(err && err.message ? err.message : 'Erreur lors de la lecture du PDF.');
    }
  }

  function splitSentences(text) {
    return String(text ?? '')
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?؟؛])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 25);
  }

  function extractTopKeywords(text, limit = 16) {
    const stopWords = new Set([
      'les', 'des', 'une', 'dans', 'pour', 'par', 'sur', 'avec', 'sans', 'sous', 'entre',
      'que', 'qui', 'quoi', 'dont', 'où', 'est', 'sont', 'était', 'étaient', 'être', 'avoir',
      'a', 'ont', 'au', 'aux', 'du', 'de', 'la', 'le', 'un', 'et', 'ou', 'mais', 'donc',
      'car', 'ni', 'ne', 'pas', 'plus', 'moins', 'très', 'tout', 'tous', 'toute', 'toutes',
      'ce', 'cet', 'cette', 'ces', 'son', 'sa', 'ses', 'leur', 'leurs', 'notre', 'nos',
      'votre', 'vos', 'mon', 'ma', 'mes', 'ton', 'ta', 'tes', 'se', 'si', 'en', 'y',
      'il', 'elle', 'ils', 'elles', 'nous', 'vous', 'je', 'tu', 'on', 'comme', 'aussi',
      'ainsi', 'peut', 'peuvent', 'doit', 'doivent', 'cela', 'ceci', 'celui', 'celle',
      'من', 'في', 'على', 'إلى', 'عن', 'مع', 'هذا', 'هذه', 'ذلك', 'تلك', 'التي', 'الذي',
      'الذين', 'كان', 'كانت', 'يكون', 'تكون', 'أو', 'ثم', 'لم', 'لن', 'لا', 'ما', 'قد',
      'بين', 'حول', 'كل', 'بعض', 'غير', 'أي', 'أن', 'إن'
    ]);

    const freq = new Map();
    const words = String(text ?? '').match(/[\p{L}\p{N}_-]{3,}/gu) || [];

    for (const raw of words) {
      const lower = raw.toLowerCase();
      if (stopWords.has(lower) || /^\d+$/.test(lower)) continue;
      freq.set(lower, (freq.get(lower) || 0) + 1);
    }

    return Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([word]) => word);
  }

  function buildSummaryHtml(content) {
    const sentences = splitSentences(content);
    const chosen = sentences.slice(0, 8);

    if (chosen.length === 0) {
      return `<p>${formatInline(content.slice(0, 600))}</p>`;
    }

    const items = chosen
      .map((s) => `<li>${formatInline(s)}</li>`)
      .join('');

    return `
      <div class="result-section-heading">
        <i class="fa-solid fa-align-left"></i>
        <span>Résumé du cours</span>
      </div>
      <ul class="summary-list">${items}</ul>
    `;
  }

  function buildKeywordsHtml(content) {
    const keywords = extractTopKeywords(content, 18);
    if (keywords.length === 0) {
      return `<p>Aucun mot-clé détecté.</p>`;
    }

    const badges = keywords
      .map((kw) => `<span class="keyword-badge">${escapeHtml(kw)}</span>`)
      .join('');

    return `
      <div class="result-section-heading">
        <i class="fa-solid fa-key"></i>
        <span>Mots-clés</span>
      </div>
      <div class="keywords-grid">${badges}</div>
    `;
  }

  function buildFlashcardsHtml(content) {
    const sentences = splitSentences(content);
    const keywords = extractTopKeywords(content, 8);
    const cards = [];

    for (let i = 0; i < Math.min(8, sentences.length); i++) {
      const kw = keywords[i] || `Point ${i + 1}`;
      cards.push({
        front: `Notion : ${kw}`,
        back: sentences[i]
      });
    }

    if (cards.length === 0) {
      cards.push({
        front: 'Contenu',
        back: content.slice(0, 220)
      });
    }

    const htmlCards = cards
      .map(
        (c) => `
        <div class="flashcard" title="Cliquez pour retourner">
          <div class="flashcard-inner">
            <div class="flashcard-front">
              <small>Recto</small>
              <div>${formatInline(c.front)}</div>
            </div>
            <div class="flashcard-back">
              <small>Verso</small>
              <div>${formatInline(c.back)}</div>
            </div>
          </div>
        </div>
      `
      )
      .join('');

    return `
      <div class="result-section-heading">
        <i class="fa-solid fa-layer-group"></i>
        <span>Flashcards</span>
      </div>
      <div class="flashcards-grid">${htmlCards}</div>
    `;
  }

  function buildQuizHtml(content) {
    const sentences = splitSentences(content);
    const keywords = extractTopKeywords(content, 24);
    const letters = ['A', 'B', 'C', 'D'];
    const questions = [];

    for (let i = 0; i < 10; i++) {
      const baseSentence = sentences.length > 0
        ? sentences[i % sentences.length]
        : content.slice(0, 140);

      const wordsInSent = baseSentence.match(/[\p{L}]{4,}/gu) || [];
      const targetWord =
        wordsInSent.find((w) => keywords.includes(w.toLowerCase())) ||
        keywords[i % Math.max(1, keywords.length)] ||
        wordsInSent[0] ||
        'Concept';

      const maskedQuestion = baseSentence.replace(
        new RegExp(`\\b${escapeRegex(targetWord)}\\b`, 'i'),
        '_____'
      );

      const distractors = keywords
        .filter((k) => k.toLowerCase() !== targetWord.toLowerCase())
        .slice(i * 3, i * 3 + 3);

      while (distractors.length < 3) {
        distractors.push(`Option ${distractors.length + 1}`);
      }

      const pool = [targetWord, ...distractors.slice(0, 3)];
      const correctIdx = i % 4;
      const rotated = [...pool];
      const temp = rotated[0];
      rotated[0] = rotated[correctIdx];
      rotated[correctIdx] = temp;

      const correctLetter = letters[correctIdx];

      const optionsHtml = rotated
        .map((optText, idx) => {
          const letter = letters[idx];
          return `
            <button
              type="button"
              class="quiz-option"
              data-letter="${letter}"
              data-correct="${correctLetter}"
            >
              <strong>${letter}.</strong> ${escapeHtml(optText)}
            </button>
          `;
        })
        .join('');

      questions.push(`
        <div class="quiz-card">
          <h4>${i + 1}. Complétez selon le PDF : "${formatInline(maskedQuestion)}"</h4>
          <div class="quiz-options">
            ${optionsHtml}
          </div>
          <div class="quiz-feedback" style="display:none;">
            <strong>Réponse correcte : ${correctLetter} (${escapeHtml(targetWord)})</strong>
            <div style="margin-top:4px; color:#cbd5e1;">${formatInline(baseSentence)}</div>
          </div>
        </div>
      `);
    }

    return `
      <div class="result-section-heading">
        <i class="fa-solid fa-clipboard-question"></i>
        <span>Quiz (10 questions — 1 seule réponse correcte par question)</span>
      </div>
      ${questions.join('')}
    `;
  }

  function escapeRegex(str) {
    return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function runAction(mode) {
    if (state.isBusy) return;

    const content = getSourceContent();
    if (!content) {
      showWarning('Veuillez importer un fichier PDF ou saisir du texte.');
      return;
    }

    setActiveTabs(mode);
    state.isBusy = true;

    showLoader(`Traitement (${MODE_LABELS[mode] || mode})...`);

    setTimeout(() => {
      try {
        if (!dom.result) return;
        dom.result.classList.remove('result-animate');
        void dom.result.offsetWidth;
        dom.result.classList.add('result-animate');

        if (dom.resultSubtitle) {
          dom.resultSubtitle.textContent = `Mode : ${MODE_LABELS[mode] || mode}`;
        }

        if (mode === 'quiz') {
          dom.result.innerHTML = buildQuizHtml(content);
        } else if (mode === 'keywords') {
          dom.result.innerHTML = buildKeywordsHtml(content);
        } else if (mode === 'flashcards') {
          dom.result.innerHTML = buildFlashcardsHtml(content);
        } else {
          dom.result.innerHTML = buildSummaryHtml(content);
        }

        state.lastRawText = dom.result.innerText || '';
      } finally {
        state.isBusy = false;
      }
    }, 120);
  }

  function bindEvents() {
    if (dom.pdfInput) {
      dom.pdfInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) handlePdfFile(file);
      });
    }

    if (dom.uploadBox) {
      dom.uploadBox.addEventListener('dragover', (e) => {
        e.preventDefault();
        dom.uploadBox.classList.add('drag-over');
      });

      dom.uploadBox.addEventListener('dragleave', () => {
        dom.uploadBox.classList.remove('drag-over');
      });

      dom.uploadBox.addEventListener('drop', (e) => {
        e.preventDefault();
        dom.uploadBox.classList.remove('drag-over');
        const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) {
          if (dom.pdfInput) {
            try {
              dom.pdfInput.files = e.dataTransfer.files;
            } catch (_) {}
          }
          handlePdfFile(file);
        }
      });
    }

    if (dom.courseInput) {
      dom.courseInput.addEventListener('input', updateStats);
    }

    if (dom.copyBtn) {
      dom.copyBtn.addEventListener('click', async () => {
        const textToCopy = dom.result ? (dom.result.innerText || '').trim() : state.lastRawText;
        if (!textToCopy) return;
        try {
          await navigator.clipboard.writeText(textToCopy);
          dom.copyBtn.classList.add('copied');
          const span = dom.copyBtn.querySelector('span');
          const oldLabel = span ? span.textContent : 'Copier';
          if (span) span.textContent = 'Copié';
          setTimeout(() => {
            dom.copyBtn.classList.remove('copied');
            if (span) span.textContent = oldLabel;
          }, 1500);
        } catch (_) {}
      });
    }

    if (dom.clearAllBtn) {
      dom.clearAllBtn.addEventListener('click', () => {
        state.pdfText = '';
        state.pdfFileName = '';
        state.pdfPages = 0;
        state.lastRawText = '';
        if (dom.pdfInput) dom.pdfInput.value = '';
        if (dom.courseInput) dom.courseInput.value = '';
        if (dom.pdfStatusText) {
          dom.pdfStatusText.innerHTML = '<strong>Cliquez ou glissez</strong> votre fichier PDF ici';
        }
        if (dom.pdfFileDetails) {
          dom.pdfFileDetails.textContent = 'Extraction automatique du texte du cours';
        }
        updateStats();
        if (dom.result) {
          dom.result.innerHTML = `
            <div class="empty-state">
              <div class="empty-icon">
                <i class="fa-solid fa-book"></i>
              </div>
              <h3>Prêt pour l'analyse</h3>
              <p>Importez un PDF ou écrivez votre cours ci-dessus, puis cliquez sur un bouton pour commencer.</p>
            </div>
          `;
        }
      });
    }

    document.addEventListener('click', (e) => {
      const quizOpt = e.target.closest('.quiz-option');
      if (quizOpt) {
        const card = quizOpt.closest('.quiz-card');
        if (!card) return;

        const chosen = (quizOpt.getAttribute('data-letter') || '').toUpperCase();
        const correct = (quizOpt.getAttribute('data-correct') || '').toUpperCase();

        card.querySelectorAll('.quiz-option').forEach((btn) => {
          btn.disabled = true;
          const letter = (btn.getAttribute('data-letter') || '').toUpperCase();
          if (letter === correct) {
            btn.classList.add('correct');
          } else if (btn === quizOpt && chosen !== correct) {
            btn.classList.add('wrong');
          }
        });

        const feedback = card.querySelector('.quiz-feedback');
        if (feedback) {
          feedback.style.display = 'block';
        }
        return;
      }

      const flashcard = e.target.closest('.flashcard');
      if (flashcard) {
        flashcard.classList.toggle('flipped');
        return;
      }

      const modeBtn = e.target.closest('[data-mode]');
      if (modeBtn) {
        const mode = modeBtn.getAttribute('data-mode');
        if (mode) {
          runAction(mode);
        }
        return;
      }

      const navItem = e.target.closest('.sidebar-menu li[data-section]');
      if (navItem) {
        const section = navItem.getAttribute('data-section');
        document.querySelectorAll('.sidebar-menu li').forEach((li) => li.classList.remove('active'));
        navItem.classList.add('active');

        if (section === 'pdf' && dom.uploadSection) {
          dom.uploadSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (section === 'editor' && dom.courseInput) {
          dom.courseInput.focus();
        } else if (section === 'quiz') {
          runAction('quiz');
        }
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    setActiveTabs('summary');
    updateStats();
    bindEvents();
  });
})();