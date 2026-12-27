# Birthday calendar

A small web app. Add people's dates of birth and it serves calendar (ICS)
links with titles such as "🎂 Sam turns 40". It needs Node 22 and has no
dependencies.

## Run it

```bash
PASSWORD=choose-one node server.mjs     # http://localhost:8090
node --test birthday.spec.mjs           # tests
```

## Host it on Coolify

`docker-compose.yml` is ready for Coolify's Docker Compose build pack:

1. Add this repository as an application, with the build pack set to Docker Compose.
2. Set the `app` service's domain to `https://your-address:8090`. The port only
   tells Coolify's proxy where the app listens; visitors use the normal address.
3. Set the `PASSWORD` environment variable to something long and random. The app
   does not limit login attempts.
4. Deploy, then set a backup schedule for the `data` volume.

## Log in and back up

Log in with any username and your password. Everything is stored in
`data/birthdays.json` (git-ignored). Back that file up: it also holds the
secret part of your calendar links.

## Get it onto a Whale Framely calendar

**Live link.** The app must be reachable from the internet over HTTPS (a VPS,
a hosting service or a tunnel), because the calendar service has to fetch it.

- Straight to Framely: User > Sync Calendar > URL Sync, then paste a group's link.
- Through Google Calendar: on the web, Other calendars > + > From URL. Set the
  colour there, then sync your Google account in Framely and tick that calendar.
  Google decides how often it refreshes, and this can take a day or so.

**Without hosting.** Run the app on your computer, press Download, and import
the file into a new Google calendar. Import again after changing the list; to
drop removed people, delete that Google calendar first.

## Good to know

- Each year is its own event, because a repeating event can't change its title.
  Links cover last year to 10 years ahead and roll forward by themselves. A
  downloaded file does not.
- 29 February birthdays show on 28 February in other years.
- Don't know the birth year? Enter the age they turn on their next birthday and
  the app works it out. A birthday today counts as the next one.
- Leave both blank to show "Sam's birthday" with no age.
- Colours are included in the feed, but many calendar apps ignore them. That is
  why each group has its own link, which you can colour in the calendar app.
- Anyone with a link can read the birthdays in it. To cancel the links, stop the
  app, change `token` in `birthdays.json`, and start it again.
