import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View, Text, Dimensions, Image, TouchableOpacity, Modal, TextInput,
  FlatList, ActivityIndicator, Platform, KeyboardAvoidingView,
  Animated, PanResponder, Alert, Share,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as MediaLibrary from 'expo-media-library';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Purchases from 'react-native-purchases';
import { AdMobBanner, AdMobRewarded } from 'expo-ads-admob';

var SW = Dimensions.get('window').width;
var SH = Dimensions.get('window').height;
var CARD_W = SW - 32;
var CARD_H = SH * 0.50;
var TX = 120;
var TY = -100;
var EXIT = 500;
var PG = 50;
var CACHE_KEY = 'photoswipe_all_ids';
var CACHE_TTL = 1000 * 60 * 60 * 24;
var QUOTA_KEY = 'photoswipe_daily_quota';
var PREMIUM_KEY = 'photoswipe_premium';
var SEEN_KEY = 'photoswipe_seen_ids';
var DAILY_LIMIT = 50;
var AD_BONUS = 20;
var AD_BANNER_H = 80;

/* ╔══════════════════════════════════════════════════════╗
   ║  REMPLACE CES VALEURS PAR TES VRAIES CLES API       ║
   ╚══════════════════════════════════════════════════════╝ */
var REVENUECAT_API_KEY = Platform.OS === 'ios'
  ? 'appl_XXXXXXXXXXXXXXXXXX'       /* RevenueCat > API Keys > iOS */
  : 'goog_XXXXXXXXXXXXXXXXXX';      /* RevenueCat > API Keys > Android */
var REVENUECAT_ENTITLEMENT = 'premium';
var ADMOB_BANNER_ID = Platform.OS === 'ios'
  ? 'ca-app-pub-XXXXXXXXXXXXXXXX/YYYYYY'   /* AdMob > iOS > Banner */
  : 'ca-app-pub-8695809635721911/7195608783';  /* AdMob > Android > Banner */
var ADMOB_REWARDED_ID = Platform.OS === 'ios'
  ? 'ca-app-pub-XXXXXXXXXXXXXXXX/ZZZZZZ'   /* AdMob > iOS > Rewarded */
  : 'ca-app-pub-8695809635721911/7621208098';  /* AdMob > Android > Rewarded */
/* Pour tester, utilise ces IDs de test Google :
   Banner iOS:       ca-app-pub-3940256099942544/2934735716
   Banner Android:   ca-app-pub-3940256099942544/6300978111
   Rewarded iOS:     ca-app-pub-3940256099942544/1712485313
   Rewarded Android: ca-app-pub-3940256099942544/5224354917
*/

function shuffle(arr) {
  var a = arr.slice();
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
  }
  return a;
}

function getTodayKey() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }

/* ── SEEN IDS (24h dedup) ── */
function loadSeenIds() {
  return AsyncStorage.getItem(SEEN_KEY).then(function (raw) {
    if (!raw) return {};
    try {
      var data = JSON.parse(raw);
      if (data.date !== getTodayKey()) return {};
      return data.ids || {};
    } catch (e) { return {}; }
  });
}
function saveSeenIds(ids) {
  return AsyncStorage.setItem(SEEN_KEY, JSON.stringify({ date: getTodayKey(), ids: ids })).catch(function () {});
}

function getQuotaData() {
  return AsyncStorage.getItem(QUOTA_KEY).then(function (raw) {
    if (!raw) return { date: getTodayKey(), used: 0, bonus: 0 };
    try { var d = JSON.parse(raw); return d.date !== getTodayKey() ? { date: getTodayKey(), used: 0, bonus: 0 } : d; }
    catch (e) { return { date: getTodayKey(), used: 0, bonus: 0 }; }
  });
}
function saveQuotaData(data) { return AsyncStorage.setItem(QUOTA_KEY, JSON.stringify(data)).catch(function () {}); }
function checkPremium() {
  return Purchases.getCustomerInfo().then(function (info) {
    var active = info.entitlements.active[REVENUECAT_ENTITLEMENT] !== undefined;
    AsyncStorage.setItem(PREMIUM_KEY, JSON.stringify({ active: active })).catch(function () {});
    return active;
  }).catch(function () {
    /* Fallback to cached value if offline */
    return AsyncStorage.getItem(PREMIUM_KEY).then(function (raw) {
      if (!raw) return false;
      try { return JSON.parse(raw).active === true; } catch (e) { return false; }
    });
  });
}

/* ── THEMES ── */
var themes = {
  dark: {
    bg: '#09090b', card: '#18181b', surface: '#121215', text: '#fafafa',
    textSecondary: '#a1a1aa', textMuted: '#52525b', border: '#27272a', borderLight: '#3f3f46',
    keep: '#34d399', keepBg: 'rgba(52,211,153,0.12)',
    del: '#f87171', delBg: 'rgba(248,113,113,0.12)',
    album: '#a78bfa', albumBg: 'rgba(167,139,250,0.12)',
    accent: '#e94560', overlay: 'rgba(0,0,0,0.7)', statusBar: 'light',
  },
  light: {
    bg: '#f8f9fa', card: '#ffffff', surface: '#f1f3f5', text: '#09090b',
    textSecondary: '#71717a', textMuted: '#a1a1aa', border: '#e4e4e7', borderLight: '#d4d4d8',
    keep: '#10b981', keepBg: 'rgba(16,185,129,0.08)',
    del: '#ef4444', delBg: 'rgba(239,68,68,0.08)',
    album: '#8b5cf6', albumBg: 'rgba(139,92,246,0.08)',
    accent: '#e94560', overlay: 'rgba(0,0,0,0.4)', statusBar: 'dark',
  },
};

/* ── TOAST ── */
function ToastComponent(props) {
  var t = props.theme; var message = props.message; var type = props.type; var onDone = props.onDone;
  var opacity = useRef(new Animated.Value(0)).current;
  var translateY = useRef(new Animated.Value(-40)).current;
  var scale = useRef(new Animated.Value(0.9)).current;
  var colors = { keep: [t.keep, '#fff'], delete: [t.del, '#fff'], album: [t.album, '#fff'], error: ['#ef4444', '#fff'] };
  var pair = colors[type] || colors.keep;
  useEffect(function () {
    Animated.parallel([
      Animated.spring(opacity, { toValue: 1, useNativeDriver: true, friction: 8 }),
      Animated.spring(translateY, { toValue: 0, useNativeDriver: true, friction: 8 }),
      Animated.spring(scale, { toValue: 1, useNativeDriver: true, friction: 8 }),
    ]).start(function () {
      setTimeout(function () {
        Animated.parallel([
          Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }),
          Animated.timing(translateY, { toValue: -20, duration: 200, useNativeDriver: true }),
        ]).start(function () { if (onDone) onDone(); });
      }, 1400);
    });
  }, []);
  return (
    <Animated.View style={{ position: 'absolute', top: Platform.OS === 'ios' ? 58 : 42, alignSelf: 'center', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 100, zIndex: 9999, backgroundColor: pair[0], opacity: opacity, transform: [{ translateY: translateY }, { scale: scale }], shadowColor: pair[0], shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.35, shadowRadius: 12, elevation: 8 }}>
      <Text style={{ fontSize: 13, fontWeight: '600', color: pair[1], letterSpacing: 0.2 }}>{message}</Text>
    </Animated.View>
  );
}

/* ── ALBUM MODAL ── */
function AlbumModal(props) {
  var t = props.theme; var visible = props.visible; var albums = props.albums;
  var loading = props.loading; var onSelect = props.onSelect; var onCreate = props.onCreate; var onClose = props.onClose;
  var stC = useState(false); var creating = stC[0]; var setCreating = stC[1];
  var stN = useState(''); var name = stN[0]; var setName = stN[1];
  useEffect(function () { if (!visible) { setCreating(false); setName(''); } }, [visible]);
  var submit = function () { var n = name.trim(); if (n) { onCreate(n); setName(''); setCreating(false); } };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <TouchableOpacity style={{ flex: 1, backgroundColor: t.overlay, justifyContent: 'flex-end' }} activeOpacity={1} onPress={onClose}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ justifyContent: 'flex-end' }}>
          <TouchableOpacity activeOpacity={1}>
            <View style={{ backgroundColor: t.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 24, paddingBottom: 44, maxHeight: SH * 0.7 }}>
              <View style={{ width: 36, height: 4, backgroundColor: t.borderLight, borderRadius: 2, alignSelf: 'center', marginBottom: 24 }} />
              <Text style={{ color: t.text, fontSize: 22, fontWeight: '700', letterSpacing: -0.5 }}>Ajouter a un album</Text>
              <Text style={{ color: t.textSecondary, fontSize: 14, marginTop: 6, marginBottom: 24 }}>Choisir un album ou en creer un nouveau</Text>
              {!creating ? (
                <TouchableOpacity style={{ padding: 16, borderRadius: 16, alignItems: 'center', marginBottom: 16, backgroundColor: t.accent }} onPress={function () { setCreating(true); }} activeOpacity={0.8}>
                  <Text style={{ color: '#fff', fontSize: 15, fontWeight: '700' }}>+ Nouvel album</Text>
                </TouchableOpacity>
              ) : (
                <View style={{ flexDirection: 'row', marginBottom: 16 }}>
                  <TextInput autoFocus value={name} onChangeText={setName} onSubmitEditing={submit} placeholder="Nom de l album..." placeholderTextColor={t.textMuted} returnKeyType="done" style={{ flex: 1, padding: 14, paddingHorizontal: 18, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, borderRadius: 14, color: t.text, fontSize: 15, marginRight: 10 }} />
                  <TouchableOpacity style={{ paddingHorizontal: 20, paddingVertical: 14, backgroundColor: t.accent, borderRadius: 14, justifyContent: 'center', opacity: name.trim() ? 1 : 0.4 }} onPress={submit} disabled={!name.trim()}>
                    <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>Creer</Text>
                  </TouchableOpacity>
                </View>
              )}
              {loading ? (<ActivityIndicator color={t.accent} style={{ marginTop: 24 }} />) : (
                <FlatList data={albums} keyExtractor={function (i) { return i.id; }} showsVerticalScrollIndicator={false} renderItem={function (info) {
                  var item = info.item;
                  return (
                    <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', padding: 16, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, borderRadius: 16, marginBottom: 8 }} onPress={function () { onSelect(item); }} activeOpacity={0.7}>
                      <View style={{ width: 42, height: 42, borderRadius: 12, backgroundColor: t.albumBg, alignItems: 'center', justifyContent: 'center', marginRight: 14 }}><Text style={{ fontSize: 18 }}>{'📁'}</Text></View>
                      <View style={{ flex: 1 }}><Text style={{ color: t.text, fontSize: 15, fontWeight: '600' }}>{item.title}</Text><Text style={{ color: t.textMuted, fontSize: 12, marginTop: 3 }}>{item.assetCount + ' photo' + (item.assetCount !== 1 ? 's' : '')}</Text></View>
                      <Text style={{ color: t.textMuted, fontSize: 20 }}>{'>'}</Text>
                    </TouchableOpacity>
                  );
                }} />
              )}
            </View>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </TouchableOpacity>
    </Modal>
  );
}

/* ── PHOTO VIEWER MODAL ── */
function PhotoViewerModal(props) {
  var t = props.theme; var visible = props.visible; var photo = props.photo;
  var onClose = props.onClose; var onShare = props.onShare;
  if (!photo) return null;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <Image source={{ uri: photo.uri }} style={{ flex: 1 }} resizeMode="contain" />
        {/* Top bar */}
        <View style={{ position: 'absolute', top: Platform.OS === 'ios' ? 50 : 34, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16 }}>
          <TouchableOpacity onPress={onClose} activeOpacity={0.7} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#fff', fontSize: 20, fontWeight: '600' }}>{'✕'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onShare} activeOpacity={0.7} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 14, height: 14, borderWidth: 1.5, borderColor: '#fff', borderTopWidth: 0, borderRadius: 2, marginTop: 6 }} />
              <View style={{ position: 'absolute', top: 0, width: 1.5, height: 12, backgroundColor: '#fff' }} />
              <View style={{ position: 'absolute', top: 0, width: 8, height: 8, borderTopWidth: 1.5, borderRightWidth: 1.5, borderColor: '#fff', transform: [{ rotate: '-45deg' }], marginTop: -1 }} />
            </View>
          </TouchableOpacity>
        </View>
        {/* Bottom info */}
        <View style={{ position: 'absolute', bottom: Platform.OS === 'ios' ? 40 : 24, left: 0, right: 0, alignItems: 'center' }}>
          {photo.creationTime ? (
            <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 14, fontWeight: '500' }}>
              {new Date(photo.creationTime).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}
            </Text>
          ) : null}
          {photo.location ? (
            <Text style={{ color: 'rgba(255,255,255,0.45)', fontSize: 12, marginTop: 4 }}>{'📍 ' + photo.location}</Text>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

/* ── PAYWALL MODAL ── */
function PaywallModal(props) {
  var t = props.theme; var visible = props.visible; var onClose = props.onClose;
  var onSubscribe = props.onSubscribe; var onWatchAd = props.onWatchAd;
  var quotaUsed = props.quotaUsed; var quotaMax = props.quotaMax; var adLoading = props.adLoading;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: t.overlay, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: SW - 48, backgroundColor: t.card, borderRadius: 28, padding: 28, alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 20 }, shadowOpacity: 0.4, shadowRadius: 30, elevation: 20 }}>
          <Text style={{ fontSize: 48, marginBottom: 12 }}>{'🔒'}</Text>
          <Text style={{ color: t.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.5, textAlign: 'center' }}>Limite atteinte</Text>
          <Text style={{ color: t.textSecondary, fontSize: 15, textAlign: 'center', marginTop: 8, lineHeight: 22, paddingHorizontal: 8 }}>
            {'Tu as trie ' + quotaUsed + '/' + quotaMax + ' photos aujourd\'hui. Passe en illimite ou regarde une pub !'}
          </Text>
          <View style={{ width: '100%', height: 6, backgroundColor: t.surface, borderRadius: 3, marginTop: 20, overflow: 'hidden' }}>
            <View style={{ width: '100%', height: 6, backgroundColor: t.accent, borderRadius: 3 }} />
          </View>
          <Text style={{ color: t.textMuted, fontSize: 11, marginTop: 6 }}>{quotaUsed + ' / ' + quotaMax + ' photos triees aujourd\'hui'}</Text>
          <TouchableOpacity onPress={onSubscribe} activeOpacity={0.8} style={{ width: '100%', paddingVertical: 16, borderRadius: 16, marginTop: 24, backgroundColor: t.accent, alignItems: 'center', shadowColor: t.accent, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.3, shadowRadius: 12, elevation: 6 }}>
            <Text style={{ color: '#fff', fontSize: 17, fontWeight: '800', letterSpacing: 0.3 }}>Passer en illimite</Text>
            <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 13, marginTop: 4, fontWeight: '500' }}>4,99 EUR/mois - Sans engagement</Text>
          </TouchableOpacity>
          <View style={{ flexDirection: 'row', alignItems: 'center', width: '100%', marginVertical: 20 }}>
            <View style={{ flex: 1, height: 1, backgroundColor: t.border }} />
            <Text style={{ color: t.textMuted, fontSize: 12, marginHorizontal: 14, fontWeight: '600' }}>OU</Text>
            <View style={{ flex: 1, height: 1, backgroundColor: t.border }} />
          </View>
          <TouchableOpacity onPress={onWatchAd} activeOpacity={0.8} disabled={adLoading} style={{ width: '100%', paddingVertical: 14, borderRadius: 16, backgroundColor: t.surface, borderWidth: 1.5, borderColor: t.border, alignItems: 'center', opacity: adLoading ? 0.5 : 1 }}>
            {adLoading ? (<ActivityIndicator color={t.text} />) : (
              <View style={{ alignItems: 'center' }}>
                <Text style={{ color: t.text, fontSize: 15, fontWeight: '700' }}>{'🎬 Regarder une pub'}</Text>
                <Text style={{ color: t.textMuted, fontSize: 12, marginTop: 3 }}>{'+' + AD_BONUS + ' photos supplementaires'}</Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity onPress={onClose} activeOpacity={0.7} style={{ marginTop: 20, paddingVertical: 8 }}>
            <Text style={{ color: t.textMuted, fontSize: 13, fontWeight: '600' }}>Plus tard</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

/* ── SWIPE CARD ── */
function SwipeCard(props) {
  var t = props.theme; var photo = props.photo; var isTop = props.isTop;
  var index = props.index; var onSwipe = props.onSwipe; var onTap = props.onTap; var onShare = props.onShare;
  var pan = useRef(new Animated.ValueXY()).current;
  var keepOpacity = useRef(new Animated.Value(0)).current;
  var delOpacity = useRef(new Animated.Value(0)).current;
  var albOpacity = useRef(new Animated.Value(0)).current;
  var didMove = useRef(false);
  var isTopRef = useRef(isTop); var onSwipeRef = useRef(onSwipe);
  var onTapRef = useRef(onTap); var onShareRef = useRef(onShare);
  isTopRef.current = isTop; onSwipeRef.current = onSwipe;
  onTapRef.current = onTap; onShareRef.current = onShare;
  var reset = function () { pan.setValue({ x: 0, y: 0 }); keepOpacity.setValue(0); delOpacity.setValue(0); albOpacity.setValue(0); };
  var panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: function () { return true; },
      onMoveShouldSetPanResponder: function (e, gs) { return Math.abs(gs.dx) > 5 || Math.abs(gs.dy) > 5; },
      onPanResponderGrant: function () { didMove.current = false; },
      onPanResponderMove: function (e, gs) {
        if (!isTopRef.current) return;
        if (Math.abs(gs.dx) > 5 || Math.abs(gs.dy) > 5) didMove.current = true;
        pan.setValue({ x: gs.dx, y: gs.dy });
        keepOpacity.setValue(gs.dx > 0 ? Math.min(gs.dx / TX, 1) : 0);
        delOpacity.setValue(gs.dx < 0 ? Math.min(Math.abs(gs.dx) / TX, 1) : 0);
        albOpacity.setValue(gs.dy < 0 ? Math.min(Math.abs(gs.dy) / Math.abs(TY), 1) : 0);
      },
      onPanResponderRelease: function (e, gs) {
        if (!isTopRef.current) return;
        if (!didMove.current && Math.abs(gs.dx) < 5 && Math.abs(gs.dy) < 5) { if (onTapRef.current) onTapRef.current(); return; }
        if (gs.dy < TY || gs.vy < -1.5) { Animated.timing(pan, { toValue: { x: gs.dx, y: -SH }, duration: 280, useNativeDriver: true }).start(function () { onSwipeRef.current('up'); reset(); }); }
        else if (gs.dx > TX || gs.vx > 1.5) { Animated.timing(pan, { toValue: { x: EXIT, y: gs.dy }, duration: 280, useNativeDriver: true }).start(function () { onSwipeRef.current('right'); reset(); }); }
        else if (gs.dx < -TX || gs.vx < -1.5) { Animated.timing(pan, { toValue: { x: -EXIT, y: gs.dy }, duration: 280, useNativeDriver: true }).start(function () { onSwipeRef.current('left'); reset(); }); }
        else { Animated.spring(pan, { toValue: { x: 0, y: 0 }, friction: 6, useNativeDriver: true }).start(); keepOpacity.setValue(0); delOpacity.setValue(0); albOpacity.setValue(0); }
      },
    })
  ).current;
  var rotate = pan.x.interpolate({ inputRange: [-SW, 0, SW], outputRange: ['-12deg', '0deg', '12deg'], extrapolate: 'clamp' });
  var dateStr = '';
  if (photo.creationTime) { try { dateStr = new Date(photo.creationTime).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) {} }
  var locationStr = photo.location || '';
  var hasInfo = dateStr || locationStr;
  var cardStyle = isTop ? { transform: [{ translateX: pan.x }, { translateY: pan.y }, { rotate: rotate }] } : { transform: [{ scale: 1 - index * 0.05 }], opacity: 1 - index * 0.15 };
  return (
    <Animated.View {...panResponder.panHandlers} style={[{ position: 'absolute', width: CARD_W, height: CARD_H, borderRadius: 24, overflow: 'hidden', backgroundColor: t.card, zIndex: 10 - index, top: index * 10, shadowColor: '#000', shadowOffset: { width: 0, height: 12 }, shadowOpacity: 0.3, shadowRadius: 24, elevation: 12 }, cardStyle]}>
      <Image source={{ uri: photo.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
      {/* Share button - iOS style */}
      {isTop ? (
        <TouchableOpacity onPress={function () { if (onShareRef.current) onShareRef.current(); }} activeOpacity={0.7} style={{ position: 'absolute', top: 14, right: 14, width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center', zIndex: 20 }}>
          <View style={{ alignItems: 'center', justifyContent: 'center' }}>
            {/* iOS share icon: box with arrow */}
            <View style={{ width: 14, height: 14, borderWidth: 1.5, borderColor: '#fff', borderTopWidth: 0, borderRadius: 2, marginTop: 6 }} />
            <View style={{ position: 'absolute', top: 0, width: 1.5, height: 12, backgroundColor: '#fff' }} />
            <View style={{ position: 'absolute', top: 0, width: 8, height: 8, borderTopWidth: 1.5, borderRightWidth: 1.5, borderColor: '#fff', transform: [{ rotate: '-45deg' }], marginTop: -1 }} />
          </View>
        </TouchableOpacity>
      ) : null}
      {/* Info overlay */}
      {hasInfo ? (
        <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, paddingTop: 40, paddingBottom: 16, paddingHorizontal: 18 }}>
          <View style={{ position: 'absolute', bottom: 0, left: 0, right: 0, top: 0, backgroundColor: 'rgba(0,0,0,0.45)' }} />
          {dateStr ? <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13, fontWeight: '600', position: 'relative', letterSpacing: 0.2 }}>{dateStr}</Text> : null}
          {locationStr ? <Text style={{ color: 'rgba(255,255,255,0.55)', fontSize: 12, marginTop: 3, position: 'relative' }}>{'📍 ' + locationStr}</Text> : null}
        </View>
      ) : null}
      {/* Labels */}
      {isTop ? <Animated.View style={{ position: 'absolute', top: 24, left: 16, paddingVertical: 6, paddingHorizontal: 14, borderRadius: 12, backgroundColor: t.keepBg, borderWidth: 2, borderColor: t.keep, transform: [{ rotate: '-12deg' }], opacity: keepOpacity }}><Text style={{ fontSize: 18, fontWeight: '800', letterSpacing: 1.5, color: t.keep }}>GARDER</Text></Animated.View> : null}
      {isTop ? <Animated.View style={{ position: 'absolute', top: 24, right: 56, paddingVertical: 6, paddingHorizontal: 14, borderRadius: 12, backgroundColor: t.delBg, borderWidth: 2, borderColor: t.del, transform: [{ rotate: '12deg' }], opacity: delOpacity }}><Text style={{ fontSize: 18, fontWeight: '800', letterSpacing: 1.5, color: t.del }}>SUPPR</Text></Animated.View> : null}
      {isTop ? <Animated.View style={{ position: 'absolute', bottom: hasInfo ? 70 : 40, alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 16, borderRadius: 12, backgroundColor: t.albumBg, borderWidth: 2, borderColor: t.album, opacity: albOpacity }}><Text style={{ fontSize: 16, fontWeight: '800', letterSpacing: 1.5, color: t.album }}>ALBUM</Text></Animated.View> : null}
    </Animated.View>
  );
}

/* ── MAIN APP ── */
export default function App() {
  var stDark = useState(true); var isDark = stDark[0]; var setIsDark = stDark[1];
  var t = isDark ? themes.dark : themes.light;
  var stPhotos = useState([]); var photos = stPhotos[0]; var setPhotos = stPhotos[1];
  var stPerm = useState(null); var hasPermission = stPerm[0]; var setHasPermission = stPerm[1];
  var stLoad = useState(true); var isLoading = stLoad[0]; var setIsLoading = stLoad[1];
  var stCursor = useState(null); var endCursor = stCursor[0]; var setEndCursor = stCursor[1];
  var stMore = useState(true); var hasMore = stMore[0]; var setHasMore = stMore[1];
  var stIdx = useState(0); var currentIndex = stIdx[0]; var setCurrentIndex = stIdx[1];
  var stStats = useState({ kept: 0, deleted: 0, albumed: 0 }); var stats = stStats[0]; var setStats = stStats[1];
  var stToast = useState(null); var toast = stToast[0]; var setToast = stToast[1];
  var stModal = useState(false); var showModal = stModal[0]; var setShowModal = stModal[1];
  var stAlbums = useState([]); var deviceAlbums = stAlbums[0]; var setDeviceAlbums = stAlbums[1];
  var stAL = useState(false); var albumsLoading = stAL[0]; var setAlbumsLoading = stAL[1];
  var stTrash = useState([]); var trash = stTrash[0]; var setTrash = stTrash[1];
  var stQuota = useState({ date: getTodayKey(), used: 0, bonus: 0 }); var quota = stQuota[0]; var setQuota = stQuota[1];
  var stPremium = useState(false); var isPremium = stPremium[0]; var setIsPremium = stPremium[1];
  var stPaywall = useState(false); var showPaywall = stPaywall[0]; var setShowPaywall = stPaywall[1];
  var stAdLoading = useState(false); var adLoading = stAdLoading[0]; var setAdLoading = stAdLoading[1];
  var stViewer = useState(null); var viewerPhoto = stViewer[0]; var setViewerPhoto = stViewer[1];
  var stAllIds = useState([]); var allIds = stAllIds[0]; var setAllIds = stAllIds[1];
  var stIdsLoaded = useState(false); var idsLoaded = stIdsLoaded[0]; var setIdsLoaded = stIdsLoaded[1];
  var loadingMore = useRef(false);
  var seenIdsRef = useRef({});
  var quotaMax = DAILY_LIMIT + quota.bonus;
  var quotaRemaining = Math.max(0, quotaMax - quota.used);
  var remaining = photos.length - currentIndex;

  var requestPerm = function () {
    return MediaLibrary.requestPermissionsAsync().then(function (r) { setHasPermission(r.status === 'granted'); return r.status === 'granted'; });
  };

  var fetchAllIds = function () {
    setIsLoading(true);
    Promise.all([AsyncStorage.getItem(CACHE_KEY), loadSeenIds()]).then(function (results) {
      var cached = results[0]; var seenMap = results[1];
      seenIdsRef.current = seenMap;
      var processIds = function (allFetched) {
        /* Filter out seen IDs */
        var filtered = allFetched.filter(function (id) { return !seenMap[id]; });
        if (filtered.length === 0) filtered = allFetched; /* fallback if all seen */
        var shuffled = shuffle(filtered);
        setAllIds(shuffled);
        setIdsLoaded(true);
        return loadBatch(shuffled, 0);
      };
      if (cached) {
        try {
          var data = JSON.parse(cached);
          if (data.ids && data.ts && (Date.now() - data.ts < CACHE_TTL)) return processIds(data.ids);
        } catch (e) {}
      }
      var ids = [];
      var fetchPage = function (after) {
        var opts = { first: 500, mediaType: MediaLibrary.MediaType.photo, sortBy: [MediaLibrary.SortBy.creationTime] };
        if (after) opts.after = after;
        return MediaLibrary.getAssetsAsync(opts).then(function (result) {
          result.assets.forEach(function (a) { ids.push(a.id); });
          if (result.hasNextPage && result.endCursor) return fetchPage(result.endCursor);
          return ids;
        });
      };
      return fetchPage(null).then(function (allFetched) {
        AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ ids: allFetched, ts: Date.now() })).catch(function () {});
        return processIds(allFetched);
      });
    }).catch(function (e) { console.error(e); setIsLoading(false); });
  };

  var loadBatch = function (idList, startIdx) {
    if (startIdx >= idList.length) { setHasMore(false); setIsLoading(false); return Promise.resolve(); }
    setIsLoading(true);
    var batch = idList.slice(startIdx, startIdx + PG);
    var promises = batch.map(function (id) {
      return MediaLibrary.getAssetInfoAsync(id).then(function (info) {
        var loc = '';
        if (info.location) {
          loc = info.location.city || info.location.subregion || info.location.region || '';
          if (info.location.country && loc) loc = loc + ', ' + info.location.country;
          else if (info.location.country) loc = info.location.country;
        }
        return { id: info.id, uri: info.localUri || info.uri, filename: info.filename, width: info.width, height: info.height, creationTime: info.creationTime, location: loc };
      }).catch(function () { return null; });
    });
    return Promise.all(promises).then(function (mapped) {
      var valid = mapped.filter(function (p) { return p !== null; });
      setPhotos(function (prev) { return prev.concat(valid); });
      setEndCursor(startIdx + PG);
      setHasMore(startIdx + PG < idList.length);
    }).catch(function (e) { console.error(e); })
      .finally(function () { setIsLoading(false); loadingMore.current = false; });
  };

  useEffect(function () {
    /* Init RevenueCat */
    Purchases.configure({ apiKey: REVENUECAT_API_KEY });

    /* Init AdMob rewarded */
    AdMobRewarded.setAdUnitID(ADMOB_REWARDED_ID);
    AdMobRewarded.addEventListener('rewardedVideoDidRewardUser', function () {
      var nq = { date: quota.date, used: quota.used, bonus: quota.bonus + AD_BONUS };
      setQuota(nq); saveQuotaData(nq);
      showToastMsg('+' + AD_BONUS + ' photos !', 'keep');
    });
    AdMobRewarded.addEventListener('rewardedVideoDidClose', function () {
      setAdLoading(false); setShowPaywall(false);
    });
    AdMobRewarded.addEventListener('rewardedVideoDidFailToLoad', function () {
      setAdLoading(false);
      showToastMsg('Pub non disponible', 'error');
    });

    getQuotaData().then(function (q) { setQuota(q); });
    checkPremium().then(function (p) { setIsPremium(p); });
    requestPerm().then(function (ok) { if (ok) fetchAllIds(); else setIsLoading(false); });

    return function () {
      AdMobRewarded.removeAllListeners();
    };
  }, []);

  useEffect(function () {
    if (remaining < 10 && hasMore && !isLoading && idsLoaded && !loadingMore.current && endCursor) {
      loadingMore.current = true; loadBatch(allIds, endCursor);
    }
  }, [remaining, hasMore, isLoading, idsLoaded]);

  var showToastMsg = function (msg, type) { setToast({ message: msg, type: type, key: Date.now() }); };
  var advance = function () { setCurrentIndex(function (i) { return i + 1; }); };
  var useQuota = function () {
    var nq = { date: quota.date, used: quota.used + 1, bonus: quota.bonus };
    setQuota(nq); saveQuotaData(nq);
  };
  var markSeen = function (photoId) {
    seenIdsRef.current[photoId] = true;
    saveSeenIds(seenIdsRef.current);
  };

  /* ── Share photo ── */
  var sharePhoto = function (photo) {
    if (!photo) return;
    Share.share({
      url: photo.uri,
      message: Platform.OS === 'android' ? photo.uri : undefined,
    }).catch(function () {});
  };

  var handleSwipe = useCallback(function (dir) {
    var photo = photos[currentIndex];
    if (!photo) return;
    if (!isPremium && quota.used >= (DAILY_LIMIT + quota.bonus)) { setShowPaywall(true); return; }
    if (dir === 'right') {
      setStats(function (s) { return { kept: s.kept + 1, deleted: s.deleted, albumed: s.albumed }; });
      showToastMsg('Photo gardee', 'keep');
      markSeen(photo.id); useQuota(); advance();
    } else if (dir === 'left') {
      setTrash(function (prev) { return prev.concat([photo]); });
      setStats(function (s) { return { kept: s.kept, deleted: s.deleted + 1, albumed: s.albumed }; });
      showToastMsg('Dans la corbeille', 'delete');
      markSeen(photo.id); useQuota(); advance();
    } else if (dir === 'up') {
      setAlbumsLoading(true); setShowModal(true);
      MediaLibrary.getAlbumsAsync().then(function (a) { setDeviceAlbums(a.map(function (x) { return { id: x.id, title: x.title, assetCount: x.assetCount }; })); }).catch(function (e) { console.error(e); }).finally(function () { setAlbumsLoading(false); });
    }
  }, [currentIndex, photos, isPremium, quota]);

  var handleAlbumSelect = useCallback(function (album) {
    var photo = photos[currentIndex]; if (!photo) return;
    MediaLibrary.getAssetInfoAsync(photo.id).then(function (asset) { return MediaLibrary.getAlbumAsync(album.id).then(function (alb) { if (alb) return MediaLibrary.addAssetsToAlbumAsync([asset], alb, false); }); })
      .then(function () { setStats(function (s) { return { kept: s.kept, deleted: s.deleted, albumed: s.albumed + 1 }; }); showToastMsg('Ajoutee a ' + album.title, 'album'); markSeen(photo.id); useQuota(); })
      .catch(function () { showToastMsg('Erreur ajout album', 'error'); }).finally(function () { setShowModal(false); advance(); });
  }, [currentIndex, photos, quota]);

  var handleCreateAlbum = useCallback(function (albumName) {
    var photo = photos[currentIndex]; if (!photo) return;
    MediaLibrary.getAssetInfoAsync(photo.id).then(function (asset) { return MediaLibrary.createAlbumAsync(albumName, asset, false); })
      .then(function () { setStats(function (s) { return { kept: s.kept, deleted: s.deleted, albumed: s.albumed + 1 }; }); showToastMsg('Ajoutee a ' + albumName, 'album'); markSeen(photo.id); useQuota(); })
      .catch(function () { showToastMsg('Erreur creation album', 'error'); }).finally(function () { setShowModal(false); advance(); });
  }, [currentIndex, photos, quota]);

  var confirmDelete = function () {
    if (trash.length === 0) return;
    var ids = trash.map(function (p) { return p.id; });
    MediaLibrary.deleteAssetsAsync(ids).then(function (ok) {
      if (ok) { setPhotos(function (prev) { return prev.filter(function (p) { return ids.indexOf(p.id) === -1; }); }); showToastMsg(trash.length + ' photo' + (trash.length > 1 ? 's' : '') + ' supprimee' + (trash.length > 1 ? 's' : ''), 'delete'); setTrash([]); }
    }).catch(function () { showToastMsg('Erreur suppression', 'error'); });
  };

  var handleSubscribe = function () {
    Purchases.getOfferings().then(function (offerings) {
      if (offerings.current && offerings.current.availablePackages.length > 0) {
        var pkg = offerings.current.monthly || offerings.current.availablePackages[0];
        return Purchases.purchasePackage(pkg);
      }
      throw new Error('Aucune offre disponible');
    }).then(function (result) {
      if (result.customerInfo.entitlements.active[REVENUECAT_ENTITLEMENT]) {
        setIsPremium(true);
        AsyncStorage.setItem(PREMIUM_KEY, JSON.stringify({ active: true })).catch(function () {});
        setShowPaywall(false);
        showToastMsg('Premium active !', 'keep');
      }
    }).catch(function (e) {
      if (!e.userCancelled) {
        showToastMsg('Erreur achat', 'error');
      }
    });
  };

  var handleWatchAd = function () {
    setAdLoading(true);
    AdMobRewarded.requestAdAsync().then(function () {
      return AdMobRewarded.showAdAsync();
    }).catch(function () {
      setAdLoading(false);
      showToastMsg('Pub non disponible, reessaie', 'error');
    });
  };

  /* ── SCREENS ── */
  if (hasPermission === false) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
        <StatusBar style={t.statusBar} />
        <Image source={require('./assets/logo.png')} style={{ width: 80, height: 80, marginBottom: 24 }} resizeMode="contain" />
        <Text style={{ color: t.text, fontSize: 24, fontWeight: '700', marginBottom: 8 }}>Acces galerie requis</Text>
        <Text style={{ color: t.textSecondary, fontSize: 15, textAlign: 'center', marginBottom: 32, paddingHorizontal: 48, lineHeight: 22 }}>PhotoSwipe a besoin d acces a tes photos pour fonctionner.</Text>
        <TouchableOpacity style={{ paddingHorizontal: 32, paddingVertical: 16, backgroundColor: t.accent, borderRadius: 16 }} onPress={requestPerm} activeOpacity={0.8}>
          <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>Autoriser</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (isLoading && photos.length === 0) {
    return (
      <View style={{ flex: 1, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
        <StatusBar style={t.statusBar} />
        <Image source={require('./assets/logo.png')} style={{ width: 64, height: 64, marginBottom: 20 }} resizeMode="contain" />
        <ActivityIndicator size="large" color={t.accent} />
        <Text style={{ color: t.textSecondary, fontSize: 14, marginTop: 16 }}>Chargement...</Text>
      </View>
    );
  }

  var visible = photos.slice(currentIndex, currentIndex + 3);
  var cards = [];
  for (var i = visible.length - 1; i >= 0; i--) {
    (function (idx) {
      cards.push(<SwipeCard key={visible[idx].id} photo={visible[idx]} isTop={idx === 0} index={idx} onSwipe={handleSwipe} onTap={function () { setViewerPhoto(visible[idx]); }} onShare={function () { sharePhoto(visible[idx]); }} theme={t} />);
    })(i);
  }

  var ActionBtn = function (p) {
    return (
      <TouchableOpacity onPress={p.onPress} activeOpacity={0.75} style={{ width: p.size || 56, height: p.size || 56, borderRadius: (p.size || 56) / 2, backgroundColor: p.bgColor, alignItems: 'center', justifyContent: 'center', shadowColor: p.color, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 4 }}>
        <Text style={{ fontSize: p.iconSize || 22, color: p.color, fontWeight: '700' }}>{p.icon}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <StatusBar style={t.statusBar} />

      {/* Header - centré */}
      <View style={{ alignItems: 'center', paddingTop: Platform.OS === 'ios' ? 54 : 38, paddingBottom: 4, paddingHorizontal: 20 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Image source={require('./assets/logo.png')} style={{ width: 32, height: 32, marginRight: 8 }} resizeMode="contain" />
          <Text style={{ fontSize: 22, fontWeight: '800', letterSpacing: -0.5, color: t.text }}>Photo<Text style={{ color: t.accent }}>Swipe</Text></Text>
        </View>
        {/* Theme toggle - top right */}
        <TouchableOpacity onPress={function () { setIsDark(function (d) { return !d; }); }} activeOpacity={0.7} style={{ position: 'absolute', right: 20, top: Platform.OS === 'ios' ? 54 : 38, width: 34, height: 34, borderRadius: 17, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 14 }}>{isDark ? '☀️' : '🌙'}</Text>
        </TouchableOpacity>
      </View>

      {/* Stats */}
      <View style={{ flexDirection: 'row', justifyContent: 'center', paddingVertical: 4 }}>
        <View style={{ flexDirection: 'row', backgroundColor: t.surface, borderRadius: 100, paddingHorizontal: 14, paddingVertical: 4, borderWidth: 1, borderColor: t.border }}>
          <Text style={{ fontSize: 11, fontWeight: '600', color: t.keep, marginRight: 10 }}>{'✓ ' + stats.kept}</Text>
          <Text style={{ fontSize: 11, fontWeight: '600', color: t.del, marginRight: 10 }}>{'✗ ' + stats.deleted}</Text>
          <Text style={{ fontSize: 11, fontWeight: '600', color: t.album }}>{'📁 ' + stats.albumed}</Text>
        </View>
      </View>

      {/* Quota bar */}
      {!isPremium ? (
        <View style={{ paddingHorizontal: 24, paddingBottom: 2, paddingTop: 2 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
            <Text style={{ fontSize: 10, color: t.textMuted }}>{quota.used + '/' + quotaMax + ' photos aujourd\'hui'}</Text>
            {quotaRemaining <= 10 && quotaRemaining > 0 ? <Text style={{ fontSize: 10, color: t.accent, fontWeight: '600' }}>{'Plus que ' + quotaRemaining + ' !'}</Text> : null}
          </View>
          <View style={{ height: 3, backgroundColor: t.surface, borderRadius: 2, overflow: 'hidden' }}>
            <View style={{ height: 3, backgroundColor: quotaRemaining <= 10 ? t.accent : t.keep, borderRadius: 2, width: (Math.min(quota.used / quotaMax, 1) * 100) + '%' }} />
          </View>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', justifyContent: 'center', paddingBottom: 2, paddingTop: 2 }}>
          <View style={{ backgroundColor: 'rgba(233,69,96,0.12)', paddingHorizontal: 12, paddingVertical: 3, borderRadius: 100 }}>
            <Text style={{ fontSize: 11, color: t.accent, fontWeight: '700' }}>{'⭐ Premium — Illimite'}</Text>
          </View>
        </View>
      )}

      {/* Cards + Buttons grouped together in flex zone */}
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-start', paddingTop: 8 }}>
        {/* Card container */}
        <View style={{ width: CARD_W, height: CARD_H, position: 'relative' }}>
          {remaining > 0 ? cards : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 56, marginBottom: 16 }}>{'🎉'}</Text>
              <Text style={{ color: t.text, fontSize: 24, fontWeight: '700' }}>Tout est trie !</Text>
              <Text style={{ color: t.textSecondary, fontSize: 15, marginTop: 8, textAlign: 'center', paddingHorizontal: 40 }}>{(stats.kept + stats.deleted + stats.albumed) + ' photos triees.'}</Text>
            </View>
          )}
        </View>

        {/* Action buttons - directly under cards */}
        {remaining > 0 ? (
          <View style={{ paddingTop: 14, alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingBottom: 6 }}>
              <ActionBtn icon="✗" color={t.del} bgColor={t.delBg} onPress={function () { handleSwipe('left'); }} />
              <View style={{ width: 14 }} />
              <ActionBtn icon="↑" color={t.album} bgColor={t.albumBg} size={46} iconSize={17} onPress={function () { handleSwipe('up'); }} />
              <View style={{ width: 14 }} />
              <ActionBtn icon="♥" color={t.keep} bgColor={t.keepBg} onPress={function () { handleSwipe('right'); }} />
            </View>
            <Text style={{ color: t.textMuted, fontSize: 10, textAlign: 'center', paddingBottom: 4, letterSpacing: 0.5 }}>{'← Supprimer · ↑ Album · Garder →'}</Text>
          </View>
        ) : null}

        {/* Trash button */}
        {trash.length > 0 ? (
          <TouchableOpacity onPress={confirmDelete} activeOpacity={0.8} style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', backgroundColor: t.del, paddingHorizontal: 20, paddingVertical: 11, borderRadius: 100, marginTop: 8, shadowColor: t.del, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.3, shadowRadius: 12, elevation: 6 }}>
            <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>{'🗑 Supprimer ' + trash.length + ' photo' + (trash.length > 1 ? 's' : '')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Ad banner - fixed at very bottom (hidden for premium) */}
      {!isPremium ? (
        <View style={{ backgroundColor: t.surface, borderTopWidth: 1, borderTopColor: t.border, alignItems: 'center', justifyContent: 'center', paddingBottom: Platform.OS === 'ios' ? 20 : 0, paddingTop: 4 }}>
          <AdMobBanner
            bannerSize="banner"
            adUnitID={ADMOB_BANNER_ID}
            servePersonalizedAds={false}
            onDidFailToReceiveAdWithError={function (e) { console.log('Ad error:', e); }}
          />
        </View>
      ) : (
        <View style={{ height: Platform.OS === 'ios' ? 34 : 16 }} />
      )}

      <AlbumModal visible={showModal} albums={deviceAlbums} loading={albumsLoading} onSelect={handleAlbumSelect} onCreate={handleCreateAlbum} onClose={function () { setShowModal(false); }} theme={t} />
      <PaywallModal visible={showPaywall} theme={t} onClose={function () { setShowPaywall(false); }} onSubscribe={handleSubscribe} onWatchAd={handleWatchAd} quotaUsed={quota.used} quotaMax={quotaMax} adLoading={adLoading} />
      <PhotoViewerModal visible={viewerPhoto !== null} photo={viewerPhoto} theme={t} onClose={function () { setViewerPhoto(null); }} onShare={function () { sharePhoto(viewerPhoto); }} />
      {toast ? <ToastComponent key={toast.key} message={toast.message} type={toast.type} onDone={function () { setToast(null); }} theme={t} /> : null}
    </View>
  );
}
