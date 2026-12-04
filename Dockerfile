#
# Image of a released pico-engine from npm, with the data directory on a volume at /var/pico-image.
# The published image is public.ecr.aws/f0m0d1a1/pico-engine (latest is the current release).
# To build from this checkout instead, use Dockerfile.local (docker compose build).
#
# How to run it, and the other ways to run the engine:
#   https://docs.picolabs.io/#/developing/running
#

FROM node:lts-alpine

# Create app directory
WORKDIR /usr/src/app

# Create mount point for image
VOLUME ["/var/pico-image"]
ENV PICO_ENGINE_HOME=/var/pico-image

# install the production pico-engine 
RUN npm install -g pico-engine

# run it on port 3000 (default)
EXPOSE 3000
CMD ["pico-engine"]

# This might be useful for creating a docker image of the dev env (includes parser, etc.)
# # Install app dependencies
# # A wildcard is used to ensure both package.json AND package-lock.json are copied
# # where available (npm@5+)
# COPY package*.json ./

# RUN npm install

# # Bundle app source
# COPY . .

# EXPOSE 3000
# RUN npm run clean-setup
# CMD [ "npm", "start" ]
