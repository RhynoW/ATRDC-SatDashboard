---
title: SatDashboard — Live 3D Satellite Tracker
emoji: 🛰️
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 5013
pinned: false
short_description: Live 3D satellite tracker, conjunctions & pass predictions
tags:
  - space-situational-awareness
  - satellite-tracking
  - satellite
  - orbit
  - sgp4
  - tle
  - starlink
  - space-debris
  - conjunction-analysis
  - cesium
  - visualization
  - taiwan
---

<!-- Card for the multilingual Space (RhynoWu/ATRDC-SatDashboard-i18n).
     tools/push_hf_spaces.py swaps this file in as README.md when pushing to hf-i18n;
     the Chinese Space and GitHub use README.md. -->

# SatDashboard — Live 3D Satellite Tracker & Space Situational Awareness

**Open the app: <https://rhynowu-atrdc-satdashboard-i18n.hf.space/>** (English by default; Chinese and Japanese available).
Chinese edition: <https://huggingface.co/spaces/RhynoWu/ATRDC-SatDashboard>.
Guide with screenshots, use cases and limitations: <https://rhynow.github.io/cubesat-course/satdashboard-en.html>.

A free, browser-based space situational awareness (SSA) dashboard: live 3D positions of the full satellite catalog (SGP4),
conjunction screening and collision probability, satellite pass prediction, a single-satellite tracker,
Starlink coverage analysis over Taiwan, StoryMap case studies and a Kessler-syndrome debris simulation game.

## Features

| Page | Path | What it does |
|------|------|--------------|
| 3D globe | `/` | Live positions of the full catalog (vectorized SGP4), KD-tree close-approach scan, orbit arcs |
| Satellite tracker | `/tracker?norad=<NORAD ID>` | Orbital elements, ground track, station elevation, passes and eclipses in the next 24 hours, nearby objects |
| Pass prediction | `/forecast` | Several sites, up to 62 days; elevation mask, imaging opportunity, sunlight, forecast error from historical TLEs; CSV export |
| RPO close approaches | `/rpo`, `/rpo/cases` | 3D relative motion of close pairs with 3-sigma R/T/N covariance ellipsoids; collision probability is a first-order ranking proxy (Chan 2008), not an operational Pc |
| Starlink over Taiwan | `/starlink` | Visible-satellite timeline, coverage gaps, sky density, obstruction simulation, round-trip-time lower bound for seven cities |
| StoryMap | `/story` | Space events told on a 3D globe: GNSS and communication constellations, orbital maneuvers, breakups, reconnaissance satellites, launch records |
| Orbit tuner | `/orbit-tuner` | Adjust the six classical orbital elements, see the orbit instantly, get STK Connect commands |
| Orbital element history | `/orbit` | SMA, inclination, RAAN and argument-of-perigee history of one satellite |
| Debris cascade game | `/game` | Breakups (NASA Standard Breakup Model) and Kessler cascades by Monte Carlo, with mitigation decisions |
| Submarine cables | `/cable` | Global cable map with Taiwan routes and outage events |

## Data

Orbits come from public two-line element sets (Space-Track.org and CelesTrak) propagated with SGP4.
Launch groups and object identities use SATCAT, GCAT (Jonathan McDowell, CC BY 4.0) and CelesTrak supplemental GP data.
Users should check the redistribution terms of the original TLE sources.

## Source code

- GitHub: <https://github.com/RhynoW/ATRDC-SatDashboard>
- User manual (Chinese): `/manual` in the app, with a downloadable PDF
