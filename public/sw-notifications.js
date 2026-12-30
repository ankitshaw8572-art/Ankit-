/* Custom notification click & background call ring push handlers for Dharmendra Working Portal PWA */
const RING_VIBRATION_PATTERN = [500, 250, 500, 250, 500, 250, 500, 250, 500, 250, 500];

self.addEventListener('push', (event) => {
  let payload = {
    type: 'notification',
    title: 'Dharmendra Working Portal',
    body: 'You have a new portal notification.',
    url: '/',
    tag: 'dwp-notification',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        ...payload,
        ...parsed,
      };
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  // Handle call cancellation / answered on another device — stop ringing immediately
  if (payload.type === 'call:cancel' && payload.callId) {
    const tag = payload.tag || `dwp-call-${payload.callId}`;
    event.waitUntil(
      self.registration.getNotifications({ tag }).then((notifications) => {
        notifications.forEach((n) => n.close());
        if (payload.status === 'missed') {
          return self.registration.showNotification('Missed Call', {
            body: payload.callerName
              ? `Missed call from ${payload.callerName}.`
              : 'You missed a portal call.',
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag: `dwp-missed-${payload.callId}`,
            data: { url: '/', type: 'missed' },
          });
        }
        return undefined;
      })
    );
    return;
  }

  // Handle high-priority incoming voice/video call push (rings & vibrates even when app is closed)
  if (payload.type === 'call:incoming' && payload.callId) {
    const callTag = payload.tag || `dwp-call-${payload.callId}`;
    const callUrl =
      payload.url || `/?incomingCall=${encodeURIComponent(payload.callId)}`;
    const isTest = Boolean(payload.isTest);
    const notifOptions = {
      body: payload.body || 'Tap Answer to join the call.',
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: callTag,
      renotify: true,
      requireInteraction: true,
      silent: false,
      vibrate: RING_VIBRATION_PATTERN,
      timestamp: payload.timestamp || Date.now(),
      actions: isTest
        ? [{ action: 'open', title: 'OK' }]
        : [
            { action: 'answer', title: 'Answer' },
            { action: 'decline', title: 'Decline' },
          ],
      data: {
        url: callUrl,
        type: 'call:incoming',
        callId: payload.callId,
        isTest,
      },
    };

    event.waitUntil(
      Promise.all([
        self.registration.showNotification(
          payload.title || 'Incoming Portal Call',
          notifOptions
        ),
        self.clients
          .matchAll({ type: 'window', includeUncontrolled: true })
          .then((windowClients) => {
            windowClients.forEach((client) => {
              client.postMessage({
                type: 'sw:call-incoming',
                callId: payload.callId,
                isTest,
              });
            });
          }),
      ])
    );
    return;
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag: payload.tag || 'dwp-notification',
      renotify: true,
      vibrate: [200, 100, 200],
      data: { url: payload.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  const notifData = (event.notification && event.notification.data) || {};
  const action = event.action || '';
  event.notification.close();

  // Handle Decline right from the closed-app call notification banner
  if (action === 'decline' && notifData.callId && !notifData.isTest) {
    event.waitUntil(
      fetch(`/api/calls/${encodeURIComponent(notifData.callId)}/decline`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      }).catch(() => {})
    );
    return;
  }

  // Handle Answer or tapping an incoming call notification
  if (notifData.type === 'call:incoming' && notifData.callId && !notifData.isTest) {
    const callAction = action === 'answer' ? 'answer' : 'open';
    const targetUrl = `/?incomingCall=${encodeURIComponent(notifData.callId)}${
      callAction === 'answer' ? '&action=answer' : ''
    }`;
    event.waitUntil(
      self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then((windowClients) => {
          for (const client of windowClients) {
            if ('focus' in client) {
              client.postMessage({
                type: 'sw:call-action',
                action: callAction,
                callId: notifData.callId,
              });
              return client.focus();
            }
          }
          if (self.clients.openWindow) {
            return self.clients.openWindow(targetUrl);
          }
          return undefined;
        })
    );
    return;
  }

  const targetUrl = notifData.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.focus();
          if (targetUrl && client.navigate && !client.url.endsWith(targetUrl)) {
            return client.navigate(targetUrl).catch(() => client);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
