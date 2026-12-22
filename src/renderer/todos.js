'use strict';
/* global A, $, el, T, sparkSvg */
// Yapılacaklar: Claude'un iş planı (TodoWrite). Yazı kutusunun üstünde tek satırlık özet, tıklayınca tam liste;
// sağ panelde de aynı liste görünür.

// Tam liste: tamamlanan işaretli, süren kıvılcımlı, bekleyen boş halkalı.
function todoList(todos) {
  const ul = el('ul', 'todolist');
  for (const t of todos) {
    const li = el('li', t.status || 'pending');
    const mark = el('span', 'tmark');
    if (t.status === 'in_progress') { mark.classList.add('spark'); mark.innerHTML = sparkSvg(); }
    else if (t.status === 'completed') mark.textContent = '✓';
    li.append(mark, el('span', 'ttext', (t.status === 'in_progress' && t.activeForm) || t.content || ''));
    ul.append(li);
  }
  return ul;
}

function todoCounts(todos) {
  const done = todos.filter((t) => t.status === 'completed').length;
  return { done, total: todos.length, current: todos.find((t) => t.status === 'in_progress') || todos.find((t) => t.status !== 'completed') || null };
}

// Yazı kutusunun üstündeki şerit. Hepsi bitince kaybolur.
function renderTodos(s) {
  const strip = $('.todostrip', s.pane);
  if (!strip) return;
  const todos = s.todos || [];
  const c = todoCounts(todos);
  strip.textContent = '';
  strip.hidden = !todos.length || c.done === c.total;
  if (strip.hidden) { s.todosOpen = false; return; }
  const head = el('button', 'todohead');
  head.type = 'button';
  head.setAttribute('aria-expanded', String(!!s.todosOpen));
  const cur = c.current;
  const mark = el('span', 'tmark');
  if (cur && cur.status === 'in_progress') { mark.classList.add('spark'); mark.innerHTML = sparkSvg(); }
  head.append(mark, el('span', 'ttext', cur ? ((cur.status === 'in_progress' && cur.activeForm) || cur.content || '') : ''), el('span', 'tcount', `${c.done} / ${c.total}`));
  head.title = T('Yapılacaklar listesini göster');
  head.addEventListener('click', () => { s.todosOpen = !s.todosOpen; renderTodos(s); });
  strip.append(head);
  if (s.todosOpen) strip.append(todoList(todos));
}
