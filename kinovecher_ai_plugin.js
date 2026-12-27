(function () {
    'use strict';

    var PLUGIN = 'kinovecher_ai';
    if (window[PLUGIN + '_loaded']) return;
    window[PLUGIN + '_loaded'] = true;

    var DEFAULT_API = 'https://kinovecherai.bronnikovsasha.workers.dev';
    var POSTER = 'https://image.tmdb.org/t/p/w500';

    Lampa.Template.add(PLUGIN + '_screen', `
        <div class="kinovecher-ai layer">
            <div class="kinovecher-ai__body">
                <div class="kinovecher-ai__intro">
                    <div class="kinovecher-ai__title">Киновечер AI</div>
                    <div class="kinovecher-ai__subtitle">Подберём фильм под твоё настроение</div>
                </div>
                <div class="kinovecher-ai__form">
                    <div class="kinovecher-ai__label">Какой фильм хочется посмотреть?</div>
                    <div class="kinovecher-ai__mood selector" tabindex="0">Хороший фильм на вечер</div>
                    <div class="kinovecher-ai__choices">
                        <div class="kinovecher-ai__choice selector active" data-type="both">Фильмы и сериалы</div>
                        <div class="kinovecher-ai__choice selector" data-type="movie">Фильмы</div>
                        <div class="kinovecher-ai__choice selector" data-type="tv">Сериалы</div>
                    </div>
                    <div class="kinovecher-ai__actions">
                        <div class="kinovecher-ai__check selector">Проверить соединение</div>
                        <div class="kinovecher-ai__submit selector">Подобрать</div>
                    </div>
                </div>
                <div class="kinovecher-ai__status"></div>
                <div class="kinovecher-ai__results"></div>
            </div>
        </div>
    `);

    Lampa.Template.add(PLUGIN + '_styles', `
        <style>
            .kinovecher-ai { width:100%; height:100%; overflow-y:auto; }
            .kinovecher-ai__body { padding:2em 3em 4em; }
            .kinovecher-ai__intro { margin-bottom:2em; }
            .kinovecher-ai__title { font-size:2.4em; font-weight:600; }
            .kinovecher-ai__subtitle { opacity:.65; font-size:1.1em; margin-top:.4em; }
            .kinovecher-ai__form { max-width:58em; }
            .kinovecher-ai__label { font-size:1.1em; margin-bottom:.6em; }
            .kinovecher-ai__mood { width:100%; box-sizing:border-box; padding:1em; border:2px solid rgba(255,255,255,.2); border-radius:.4em; background:rgba(255,255,255,.08); }
            .kinovecher-ai__choices { display:flex; flex-wrap:wrap; gap:.7em; margin:1em 0; }
            .kinovecher-ai__choice, .kinovecher-ai__check, .kinovecher-ai__submit, .kinovecher-ai__feedback { padding:.75em 1.2em; border-radius:.35em; background:rgba(255,255,255,.1); }
            .kinovecher-ai__check { display:inline-block; margin-right:.6em; }
            .kinovecher-ai__choice.active, .kinovecher-ai__submit { background:#2878d0; }
            .kinovecher-ai__submit { display:inline-block; font-weight:600; }
            .kinovecher-ai__status { margin:1.5em 0; opacity:.8; }
            .kinovecher-ai__results { display:flex; flex-wrap:wrap; gap:1.2em; }
            .kinovecher-ai__card { width:12em; }
            .kinovecher-ai__open { display:block; width:100%; text-align:left; background:none; color:inherit; padding:0; }
            .kinovecher-ai__poster { width:100%; aspect-ratio:2/3; object-fit:cover; border-radius:.35em; background:rgba(255,255,255,.08); }
            .kinovecher-ai__name { font-size:1em; font-weight:600; margin-top:.5em; }
            .kinovecher-ai__meta { opacity:.65; font-size:.85em; margin-top:.25em; }
            .kinovecher-ai__reason { font-size:.85em; opacity:.8; margin-top:.5em; line-height:1.35; }
            .kinovecher-ai__feedbacks { display:flex; flex-wrap:wrap; gap:.35em; margin-top:.7em; }
            .kinovecher-ai__feedback { font-size:.78em; padding:.45em .6em; }
            .kinovecher-ai .selector.focus { outline:2px solid #fff; outline-offset:2px; }
        </style>
    `);

    function apiBase() {
        return DEFAULT_API;
    }

    var deviceTokenCache = '';
    var registrationPromise = null;

    function deviceToken() {
        if (deviceTokenCache) return deviceTokenCache;
        deviceTokenCache = String(Lampa.Storage.field(PLUGIN + '_device_token') || '').trim();
        return deviceTokenCache;
    }

    function registerDevice(done, fail) {
        if (deviceToken()) {
            done(deviceToken());
            return;
        }
        if (registrationPromise) {
            registrationPromise.done(function () {
                if (done) done(deviceToken());
            }).fail(fail);
            return;
        }

        registrationPromise = $.ajax({
            url: apiBase() + '/api/devices/register',
            type: 'POST',
            method: 'POST',
            contentType: 'application/json; charset=utf-8',
            dataType: 'json',
            timeout: 15000,
            cache: false
        });
        registrationPromise.done(function (data) {
            var token = data && String(data.device_token || '').trim();
            if (!token) {
                if (fail) fail(null, 'parsererror', 'Registration response has no device token');
                return;
            }
            deviceTokenCache = token;
            Lampa.Storage.set(PLUGIN + '_device_token', token);
            done(token);
        });
        registrationPromise.fail(function (xhr, textStatus, errorThrown) {
            if (fail) fail(xhr, textStatus, errorThrown);
        });
        registrationPromise.always(function () {
            registrationPromise = null;
        });
    }

    function Screen() {
        var html = $(Lampa.Template.get(PLUGIN + '_screen', {}));
        var scroll = new Lampa.Scroll({ mask: true, over: true });
        var pendingRequests = [];
        var mood = 'Хороший фильм на вечер';
        var selectedType = 'both';
        var alive = false;
        var generation = 0;

        this.create = function () {
            html.append(Lampa.Template.get(PLUGIN + '_styles', {}));
            bind();
            scroll.append(html);
            return this.render();
        };

        this.render = function () { return scroll.render(); };

        this.start = function () {
            alive = true;
            generation++;
            Lampa.Controller.add('content', {
                toggle: function () {
                    Lampa.Controller.collectionSet(scroll.render());
                    Lampa.Controller.collectionFocus(false, scroll.render());
                },
                left: function () {
                    if (Navigator.canmove('left')) Navigator.move('left');
                    else Lampa.Controller.toggle('menu');
                },
                right: function () { Navigator.move('right'); },
                up: function () {
                    if (Navigator.canmove('up')) Navigator.move('up');
                    else Lampa.Controller.toggle('head');
                },
                down: function () { Navigator.move('down'); },
                back: function () { Lampa.Activity.backward(); }
            });
            Lampa.Controller.toggle('content');
        };

        this.stop = function () {
            alive = false;
            generation++;
            abortRequests();
        };

        this.destroy = function () {
            alive = false;
            generation++;
            abortRequests();
            scroll.destroy();
            html.remove();
        };

        function abortRequests() {
            pendingRequests.forEach(function (request) {
                if (request && request.readyState !== 4) request.abort();
            });
            pendingRequests = [];
        }

        function send(method, path, body, success, error) {
            var requestGeneration = generation;

            function perform(token) {
                var headers = {};
                if (token) headers.Authorization = 'Bearer ' + token;
                var request = $.ajax({
                    url: apiBase() + path,
                    type: method,
                    method: method,
                    data: body ? JSON.stringify(body) : undefined,
                    contentType: 'application/json; charset=utf-8',
                    dataType: 'json',
                    timeout: method === 'POST' ? 60000 : 10000,
                    headers: headers,
                    cache: false
                });

                pendingRequests.push(request);
                request.done(function (data) {
                    if (alive && requestGeneration === generation && success) success(data);
                });
                request.fail(function (xhr, textStatus, errorThrown) {
                    if (alive && requestGeneration === generation && error) error(xhr, textStatus, errorThrown);
                });
                request.always(function () {
                    pendingRequests = pendingRequests.filter(function (item) {
                        return item !== request;
                    });
                });
            }

            if (path === '/health' || path === '/api/devices/register') {
                perform('');
            } else {
                registerDevice(function (token) {
                    if (alive && requestGeneration === generation) perform(token);
                }, function (xhr, textStatus, errorThrown) {
                    if (alive && requestGeneration === generation && error) error(xhr, textStatus, errorThrown);
                });
            }
        }

        function errorMessage(xhr, textStatus, errorThrown) {
            if (!xhr) return 'Сетевая ошибка: ответ запроса отсутствует.';
            var status = Number(xhr.status || 0);
            var response = xhr.responseJSON || xhr.responseText || '';
            if (typeof response === 'string') {
                var raw = response;
                try { response = JSON.parse(response); }
                catch (e) { response = raw; }
            }
            if (response && typeof response === 'object') {
                if (response.detail) return 'Сервер: ' + String(response.detail).slice(0, 180);
                if (response.message) return 'Сервер: ' + String(response.message).slice(0, 180);
            }
            if (typeof response === 'string' && response) return 'Ответ сервера: ' + response.slice(0, 180);
            if (status) return 'HTTP ' + status + (errorThrown ? ': ' + String(errorThrown).slice(0, 100) : '');
            var reason = errorThrown || textStatus || xhr.statusText || 'неизвестная ошибка';
            return 'Сетевая ошибка (' + String(reason).slice(0, 140) + ').';
        }

        function bind() {
            html.find('.kinovecher-ai__mood').text(mood).on('hover:enter', editMood);
            html.find('.kinovecher-ai__choice').on('hover:enter', function () {
                selectedType = $(this).data('type');
                html.find('.kinovecher-ai__choice').removeClass('active');
                $(this).addClass('active');
            });
            html.find('.kinovecher-ai__check').on('hover:enter', checkBackend);
            html.find('.kinovecher-ai__submit').on('hover:enter', requestRecommendations);
        }

        function editMood() {
            Lampa.Input.edit({
                title: 'Какой фильм хочется посмотреть?',
                value: mood,
                free: true,
                nosave: true,
                confirmOnly: true
            }, function (value) {
                mood = String(value || '').trim() || 'Хороший фильм на вечер';
                html.find('.kinovecher-ai__mood').text(mood);
                Lampa.Controller.toggle('content');
            });
        }

        function checkBackend() {
            html.find('.kinovecher-ai__status').text('Проверяем соединение…');
            send('GET', '/api/devices/me', null, function (data) {
                var ok = data && data.ok === true;
                html.find('.kinovecher-ai__status').text(
                    ok ? 'Соединение установлено. Этот телевизор использует отдельный профиль.' : 'Сервер ответил, но проверка не пройдена.'
                );
            }, function (xhr, textStatus, errorThrown) {
                html.find('.kinovecher-ai__status').text(
                    'Не удалось подключиться к серверу. ' + errorMessage(xhr, textStatus, errorThrown)
                );
            });
        }

        function requestRecommendations() {
            var types = selectedType === 'both' ? ['movie', 'tv'] : [selectedType];
            html.find('.kinovecher-ai__status').text('Подбираем фильмы…');
            html.find('.kinovecher-ai__results').empty();

            send('POST', '/api/recommendations', {
                mood: mood,
                media_types: types,
                limit: 5
            }, function (data) {
                var items = data && Array.isArray(data.recommendations) ? data.recommendations : [];
                html.find('.kinovecher-ai__status').text(
                    items.length ? 'Выбери фильм или отметь свою реакцию:' : 'Подходящих рекомендаций не найдено.'
                );
                items.forEach(renderCard);
                Lampa.Controller.toggle('content');
            }, function (xhr, textStatus, errorThrown) {
                var message = errorMessage(xhr, textStatus, errorThrown);
                html.find('.kinovecher-ai__status').text(message);
                Lampa.Controller.toggle('content');
            });
        }

        function renderCard(item) {
            var title = item.title || item.original_title || 'Без названия';
            var year = (item.release_date || '').slice(0, 4);
            var poster = item.poster_path ? POSTER + item.poster_path : '';
            var card = $('<div class="kinovecher-ai__card"></div>');
            var open = $('<div class="kinovecher-ai__open selector"><img class="kinovecher-ai__poster" /><div class="kinovecher-ai__name"></div><div class="kinovecher-ai__meta"></div><div class="kinovecher-ai__reason"></div></div>');
            var feedbacks = $('<div class="kinovecher-ai__feedbacks"></div>');

            open.find('.kinovecher-ai__poster').attr('src', poster);
            open.find('.kinovecher-ai__name').text(title);
            open.find('.kinovecher-ai__meta').text(
                (year ? year + ' · ' : '') +
                (item.vote_average ? '★ ' + Number(item.vote_average).toFixed(1) : '') +
                (item.media_type === 'tv' ? ' · сериал' : ' · фильм')
            );
            open.find('.kinovecher-ai__reason').text(item.reason || '');
            open.on('hover:enter', function () {
                var fullCard = $.extend({}, item, {
                    media_type: item.media_type,
                    title: item.media_type === 'movie' ? title : undefined,
                    name: item.media_type === 'tv' ? title : undefined,
                    first_air_date: item.media_type === 'tv' ? item.release_date : undefined
                });
                Lampa.Router.call('full', fullCard);
            });

            addFeedback('Просмотрено', 'watched');
            addFeedback('Нравится', 'liked');
            addFeedback('Не интересно', 'not_interested');

            function addFeedback(label, status) {
                var button = $('<div class="kinovecher-ai__feedback selector"></div>').text(label);
                button.on('hover:enter', function () {
                    sendFeedback(item, status, button);
                });
                feedbacks.append(button);
            }

            card.append(open).append(feedbacks);
            html.find('.kinovecher-ai__results').append(card);
        }

        function sendFeedback(item, status, button) {
            button.text('Сохраняем…');
            send('POST', '/api/feedback', {
                tmdb_id: item.id,
                media_type: item.media_type,
                status: status
            }, function () {
                button.text('Сохранено');
            }, function () {
                button.text('Повторить');
            });
        }
    }

    function addMenuItem() {
        var lists = $('.menu .menu__list');
        if (!lists.length) return false;
        if ($('.menu .menu__list .kinovecher-ai-menu').length) return true;

        var menu = $('<li class="menu__item selector kinovecher-ai-menu"><div class="menu__ico"><span>✦</span></div><div class="menu__text">Киновечер AI</div></li>');
        menu.on('hover:enter', function () {
            Lampa.Activity.push({
                url: '',
                title: 'Киновечер AI',
                component: PLUGIN + '_screen',
                page: 1
            });
        });
        lists.eq(0).append(menu);
        return true;
    }

    function init() {
        if (window[PLUGIN + '_initialized']) return;
        window[PLUGIN + '_initialized'] = true;

        Lampa.Component.add(PLUGIN + '_screen', Screen);

        if (!addMenuItem()) {
            var attempts = 0;
            var retryMenu = function () {
                attempts++;
                if (!addMenuItem() && attempts < 20) setTimeout(retryMenu, 500);
            };
            setTimeout(retryMenu, 500);
        }

        // Backend address and device registration are automatic; no remote-control text entry is required.
    }

    if (window.appready) init();
    else Lampa.Listener.follow('app', function (event) {
        if (event.type === 'ready') init();
    });
})();

// Trigger automated syntax validation.
