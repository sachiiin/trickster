# 3 of Spades scores

A scorekeeper for 3 of Spades (Kali Tiri), played with real cards. Plain HTML, CSS and JavaScript, with no build step.

- Bid made: bidder +2 x bid, each partner +1 x bid.
- Bid failed: bidder -2 x bid, partners 0.
- Scores are kept only in the browser that enters them. Use Settings to save or restore a backup.

## Put it on GitHub Pages

In the repository: Settings > Pages > Source: Deploy from a branch > `main`, `/ (root)` > Save.

## Test the scoring

    node --test
