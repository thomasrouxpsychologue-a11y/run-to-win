"""Génère les clips vocaux français (Piper, voix fr_FR-siwis-medium) dans voice/*.mp3 + voice/manifest.json.

Usage : python3 tools/make_voice.py /chemin/fr_FR-siwis-medium.onnx
Requiert : pip install piper-tts ; ffmpeg.
"""
import json
import os
import subprocess
import sys
import tempfile
import wave

from piper import PiperVoice

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'voice')

UNITS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze',
         'treize', 'quatorze', 'quinze', 'seize']
TENS = {20: 'vingt', 30: 'trente', 40: 'quarante', 50: 'cinquante', 60: 'soixante'}


def num_fr(n):
    if n < 17:
        return UNITS[n]
    if n < 20:
        return 'dix-' + UNITS[n - 10]
    if n == 100:
        return 'cent'
    if n < 70:
        t, u = (n // 10) * 10, n % 10
        if u == 0:
            return TENS[t]
        return TENS[t] + (' et un' if u == 1 else '-' + UNITS[u])
    if n < 80:
        return 'soixante et onze' if n == 71 else 'soixante-' + num_fr(n - 60)
    if n == 80:
        return 'quatre-vingts'
    return 'quatre-vingt-' + num_fr(n - 80)


PHRASES = {
    'secondes': 'secondes', 'seconde': 'seconde', 'minutes': 'minutes', 'minute': 'minute',
    'heure': 'heure', 'heures': 'heures', 'au_kilo': 'au kilomètre', 'entre': 'entre', 'et': 'et',
    'zone': 'zone', 'effort': 'effort', 'sur_dix': 'sur dix', 'freq_sous': 'fréquence cardiaque sous',
    'freq_entre': 'fréquence cardiaque entre', 'allure': 'allure', 'allure_libre': 'allure libre, à la sensation.',
    'rep': 'répétition', 'sur': 'sur', 'derniere_rep': 'dernière répétition !', 'mi_parcours': 'Mi-parcours.',
    'plus_une_minute': "Plus qu'une minute.", 'encore': 'Encore', 'go': 'Début de séance.', 'go_name': "Thomas, début de séance.",
    'fin': 'Séance terminée.', 'fin_name': 'Séance terminée, Thomas.',
    'note_app': "Note ton ressenti dans l'appli, sans l'arranger : le plan s'adapte à ce que tu saisis.", 'sous_cible': 'Tu es en dessous de la cible.', 'ensuite': 'Ensuite :', 'dans_10': 'Dans dix secondes :',
    'pendant': 'pendant', 'ne_pas_sprinter': 'Pas de sprint, reste en contrôle.', 'cent': 'cent', 'n200': 'deux cents',
    'kilometre': 'kilomètre', 'kilometres': 'kilomètres', 'arrivee_bouton': "Fin du segment estimée : continue jusqu'à la distance prévue, ta montre fait foi.",
    'seance_de': 'Séance :', 'pause_audio': 'Guidage en pause.',
    # Types de segment
    'k_warm': 'Échauffement', 'k_cool': 'Retour au calme', 'k_walk': 'Marche', 'k_walk_active': 'Marche active',
    'k_walk_rec': 'Marche, récupère.', 'k_run': 'Course lente', 'k_continuous': 'Course continue',
    'k_easy': 'Footing facile', 'k_medium': 'Sortie moyenne', 'k_long': 'Sortie longue',
    'k_stride': 'Course dynamique', 'k_accel': 'Accélération', 'k_rec': 'Récupération', 'k_trot': 'Trot',
    'k_tempo': 'Allure seuil', 'k_fast': 'Rapide !', 'k_hill': 'Montée', 'k_hill_soft': 'Légère montée',
    'k_descent': 'Descente souple', 'k_race': 'Allure course', 'k_test': 'Test : à fond, et régulier !',
    'k_footing_lent': 'Footing lent', 'k_plus_vite': 'Plus vite !', 'k_simulation': 'Simulation de course',
    'k_rest': 'Repos actif',
    # Types de séance
    's_frac': 'Séance de fractionné.', 's_endurance': "Séance d'endurance.", 's_medium': 'Sortie moyenne.',
    's_long': 'Sortie longue.', 's_easy': 'Footing.', 's_test': 'Séance test.', 's_rest': 'Repos actif.',
    # Encouragements
    'enc1': 'Relâche les épaules.', 'enc2': 'Respire régulièrement.', 'enc3': 'Vérifie ton allure sur la montre.',
    'enc4': 'Reste dans ta zone cardio.', 'enc5': 'Foulée courte et légère.',
    'enc6': "Garde l'effort constant.", 'enc7': 'Regarde devant toi, pas tes pieds.', 'enc8': "Si tu dois marcher, marche : note-le après la séance.",
}
for i in range(0, 101):
    PHRASES['n%d' % i] = num_fr(i)
PHRASES['une'] = 'une'  # « une minute », « une heure », « une seconde »


def main():
    model = sys.argv[1]
    voice = PiperVoice.load(model)
    os.makedirs(OUT, exist_ok=True)
    manifest = {}
    with tempfile.TemporaryDirectory() as tmp:
        for key, text in PHRASES.items():
            wav = os.path.join(tmp, key + '.wav')
            with wave.open(wav, 'wb') as wf:
                voice.synthesize_wav(text, wf)
            mp3 = os.path.join(OUT, key + '.mp3')
            subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-af',
                            'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse',
                            '-ac', '1', '-ar', '16000', '-b:a', '32k', mp3], check=True)
            manifest[key] = {'file': key + '.mp3', 'text': text}
    with open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf-8') as f:
        json.dump(manifest, f, ensure_ascii=False, indent=1)
    print(len(manifest), 'clips')


if __name__ == '__main__':
    main()
