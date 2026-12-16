// Representative page structure and direct URLs. The Firefox test blocks
// media requests with a local content security policy.
export const fixtures = {
  bluesky: [
    'div data-testid="feedItem-by-example.com"',
    "cdn.bsky.app/img/feed_thumbnail/plain/did:plc:abc/id@jpeg",
  ],
  facebook: [
    'div role="article"',
    "scontent-test.xx.fbcdn.net/v/t/a.jpg",
    'a href="/photo?fbid=1"',
  ],
  threads: [
    'div data-pressable-container="true"',
    "scontent.cdninstagram.com/v/photo.jpg",
  ],
  tiktok: [
    "article",
    "v16.tiktokcdn.com/video/clip?mime_type=video_mp4",
    "video",
  ],
  youtube: [
    "ytd-backstage-post-renderer",
    "yt3.ggpht.com/photo-id=s800",
    'div id="attachment"',
  ],
  linkedin: [
    'div class="feed-shared-update-v2"',
    "media.licdn.com/dms/image/v2/id/feedshare-shrink_1280/0/123",
  ],
  tumblr: ["article", "64.media.tumblr.com/id/s640x800/photo.jpg"],
  mastodon: [
    'div class="status"',
    "files.mastodon.social/media_attachments/files/001/small/test.png",
    'div class="media-gallery"',
  ],
  truthsocial: [
    "article",
    "static-assets-1.truthsocial.com/media_attachments/files/123/image.jpg",
  ],
  pixelfed: [
    'div class="status-card"',
    "pxscdn.com/public/m/example/image.jpg",
  ],
  lemmy: ['div class="post-listing"', "lemmy.world/pictrs/image/id.jpg"],
  vk: ['div class="post"', "sun9-1.userapi.com/image.jpg"],
  weibo: ["article", "wx1.sinaimg.cn/large/test.jpg"],
  discord: [
    'li id="chat-messages-123"',
    "media.discordapp.net/attachments/123/456/file.png?width=500&ex=123&hm=abc",
  ],
  telegram: [
    'div class="tgme_widget_message"',
    "cdn1.telesco.pe/file/id.mp4",
    "video",
  ],
  flickr: [
    'div class="photo-list-photo-view"',
    "live.staticflickr.com/123/id.jpg",
    'div class="photo-list-photo-container"',
  ],
  "500px": [
    'div class="photo-container"',
    "cdn-resize-prod-com.500px.cloud/photo/123/0.jpg",
  ],
  imgur: ['a class="Post-item"', "i.imgur.com/id.png"],
  giphy: ['a href="/gifs/hello"', "media1.giphy.com/media/hello/200.webp"],
  tenor: ["figure", "media.tenor.com/abc/hi.gif"],
  unsplash: ["figure", "images.unsplash.com/photo-123?fit=crop&w=800"],
  pexels: ["article", "images.pexels.com/photos/42/photo.jpeg"],
  deviantart: [
    'div data-testid="thumb"',
    "images-wixmp-test.wixmp.com/f/path/file.jpg",
  ],
  artstation: [
    'a href="/artwork/id"',
    "cdna.artstation.com/p/assets/images/file.webp",
  ],
  behance: [
    'a href="/gallery/42"',
    "mir-s3-cdn-cf.behance.net/projects/cover.jpg",
  ],
  dribbble: [
    'div class="shot2-item"',
    "cdn.dribbble.com/userupload/123/image.png",
  ],
};
