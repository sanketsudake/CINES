set(CMAKE_AUTOMOC ON)

# Use the same public invitation host as the web and mobile builds.
set(CINES_HOSTING_CONFIG "$ENV{CINES_HOSTING_CONFIG}" CACHE FILEPATH "Public CINES hosting configuration")
if(NOT CINES_HOSTING_CONFIG)
  set(CINES_HOSTING_CONFIG "${PROJECT_SOURCE_DIR}/hosting.json")
endif()
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${CINES_HOSTING_CONFIG}")
file(READ "${CINES_HOSTING_CONFIG}" hosting)
string(JSON zone GET "${hosting}" zone)
string(JSON play_label GET "${hosting}" playLabel)
string(JSON play_type TYPE "${hosting}" playLabel)
set(play_host "${play_label}.${zone}")
string(LENGTH "${play_host}" host_length)
if(NOT play_type STREQUAL "STRING" OR NOT zone MATCHES "^[a-z0-9.-]+[.][a-z0-9-]*[a-z]$"
   OR NOT play_label MATCHES "^[a-z0-9-]+$"
   OR host_length GREATER 253)
  message(FATAL_ERROR "Invalid public CINES host in ${CINES_HOSTING_CONFIG}")
endif()
string(REPLACE "." ";" host_labels "${play_host}")
foreach(label IN LISTS host_labels)
  string(LENGTH "${label}" label_length)
  if(label_length EQUAL 0 OR label_length GREATER 63 OR label MATCHES "^-|-$")
    message(FATAL_ERROR "Invalid DNS label in ${CINES_HOSTING_CONFIG}")
  endif()
endforeach()

add_library(cines_network STATIC
  Client.cpp Client.hpp
  Server.cpp Server.hpp
  Pairing.cpp Pairing.hpp
  Wire.cpp Wire.hpp
  Storage.cpp Storage.hpp
  Room.cpp Room.hpp
)
target_include_directories(cines_network PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}")
target_link_libraries(cines_network PUBLIC cines::core Qt6::Core Qt6::Network Qt6::Sql Qt6::WebSockets
  PRIVATE OpenSSL::Crypto cines_warnings)
target_compile_definitions(cines_network PUBLIC CINES_MULTIPLAYER PRIVATE
  QT_NO_CAST_FROM_ASCII CINES_PUBLIC_HOST="${play_host}" CINES_ZONE_SAN="*.${zone}")

add_executable(cines-roomd roomd.cpp)
target_link_libraries(cines-roomd PRIVATE cines_network cines_warnings)
target_compile_definitions(cines-roomd PRIVATE QT_NO_CAST_FROM_ASCII)
