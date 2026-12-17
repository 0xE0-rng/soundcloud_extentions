# Soundcloud Extentions
Greasemonkey script so sort Soundcloud search results by likes

![image](https://user-images.githubusercontent.com/14735397/208704299-d1135e2d-b407-47f2-969c-9d0ca909871a.png)

## Installation
- Install Tempermonkey for [firefox](https://tampermonkey.net/?ext=dhdg&browser=firefox) or [chrome](https://tampermonkey.net/?ext=dhdg&browser=chrome)
- open the soundcloud_extentions.user.js file in raw mode (or click [here](https://github.com/xerg0n/soundcloud_extentions/raw/master/soundcloud_extentions.user.js))
- confirm installation

## Usage
- search song
- the top bar should show a "sort by likes" button
- (optional) click the autoscroll button to preload some songs then can then be sorted




## Features
- sort by **Likes**
- sort by **Reposts**
- restore **Default Order**
- toggle to filter **SoundCloud Go+** entries
- **Autoscroll** to bottom a couple of times to preload songs in the UI

## Limitations
- Only the visible DOM will be sorted, so the songs have to be loaded to be sorted. For this reason the autoscroll button exists
- Only works on SoundCloud search pages (tracks, albums, playlists, all results; not on people search or artist pages)
- the playlist will remain unchanged

## Planned Features
* sort any page
* filter reposts on Feed page

## Changelog
### 0.29
- Disabled extension on `/search/people` and non-search pages (cleans up controls on SPA navigation)
- Fixed sorting on album (`/search/albums`) and playlist (`/search/sets`) search pages
- Fixed count parsing for `K`/`M` suffixes, locales (`.` and `,`), and zero-count entries
- Fixed DOM reordering and cross-browser dropdown handling
- Added **default order** option to restore original SoundCloud sorting
- Added **Go+** toggle to filter SoundCloud Go+ tracks, albums, and playlist entries


