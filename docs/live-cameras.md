# Live cameras

Ryan (2026-12-30) asked for live camera feeds from ALERTCalifornia and Caltrans District 6. They show where they matter, with no new button.

## Where they show

- **An area to watch**: "Cameras" under who to bring in, up to three pictures.
- **Any other creek or river with a camera**: folded as "Cameras nearby". Nothing loads until it is opened.
- **Explore, Live cameras** (it was "River-area cameras"): every camera as a dot on the map. Blue works, grey does not. A tap opens its picture.

A picture loads only while it is on screen, then about once a minute. 

**A tap acts on the picture itself** (Ryan, 2027-01-01: "I'd just expect it to play when I click on the thumbnail"). A Caltrans picture carries a play mark, and a tap plays its live video in the picture's own place, over the still until the first frame. Any other picture grows where it is. One is large at a time, so one video plays at a time. Stop video, or a video that fails, goes back to the picture, with the reason under it. Do not add a second player or a separate play button.
Working cameras come first; an offline ridge camera drops to the end.

## The two sources

| | Caltrans District 6 | ALERTCalifornia |
|---|---|---|
| What | 61 highway cameras in Fresno County, and 4 at the river crossings in Madera and Tulare | 26 cameras on 14 ridges: 22 in the county, 2 at North Fork, 2 at Parkfield |
| Picture | About every minute, 320 px wide | Several a minute, 1920 px wide |
| Video | Yes | No. The link opens their own viewer |
| Picture time | From the file | Printed on the picture. Their server does not let another site read the file time |
| Which are working | "In service" in the list, then the picture itself: Caltrans serves a white "Temporarily Unavailable" card as a normal picture, so a mostly white picture is not shown | Online or offline in the list, rewritten about once a minute |

Counts are from 2026-12-30.

## Terms

- **ALERTCalifornia**: free for non-commercial use with credit ([FAQ](https://alertcalifornia.org/faqs/), [terms](https://alertcalifornia.org/terms/), CC BY-NC-ND 4.0).
  Do not crop the information bar or partner logos ([crediting](https://alertcalifornia.org/crediting-and-branding/)). So pictures are never cropped or drawn over, load straight from their server, and carry "ALERTCalifornia | UC San Diego". Nothing is stored.
- **Caltrans**: free, and offered for use in other applications ([camera data](https://cwwp2.dot.ca.gov/documentation/cctv/cctv.htm)).
- **ALERTWest** is not used. It covers the same cameras, and we found no published terms for its data.

## Limits

- **No camera is confirmed to show a creek or river.** They show weather, snow, smoke and road conditions nearby.
- Fire agencies aim the ridge cameras, so a view can turn at any time. The direction is what the camera reports. On 2026-12-30 it matched the direction printed on the picture within 10 degrees for 17 of 19 cameras; Meadow Lakes 2 and one outside our list did not match.
- Some mountain cameras shut down in winter storms to save power, which is when they are wanted most. Both Fence Meadow cameras, the closest to the Garnet scar, were offline on 2026-12-30.
- At night most ridge pictures are nearly black.

## Kept by hand

`site/data/camera-watchlist.json`: the ridge list, and `places`, which names the cameras for each creek, river and burn scar. A new ALERTCalifornia camera has to be added there. New Caltrans cameras in Fresno County appear by themselves.
